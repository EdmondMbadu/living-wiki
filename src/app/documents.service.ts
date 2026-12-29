import { isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import {
  collection,
  doc as firestoreDoc,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTaskSnapshot,
} from 'firebase/storage';
import type { DocumentItem } from './atlas.models';
import { AtlasService } from './atlas.service';
import { AuthService } from './auth.service';
import {
  getFirebaseFirestore,
  getFirebaseFunctions,
  getFirebaseStorage,
} from './firebase.client';
import type { GoogleDrivePickerFile } from './google-drive-picker.service';

type PrepareDocumentUploadResponse = {
  documentId: string;
  storagePath: string;
  fileType: string;
};

type DeleteDocumentResponse = {
  deletedTopicIds: string[];
  updatedTopicIds: string[];
};

type PublicAtlasDocumentsResponse = {
  documents: Array<Record<string, unknown>>;
};

type WikiSourceDocumentLinkResponse = {
  url: string;
};

type SubmitUrlDocumentResponse = {
  documentId: string;
};

type ImportGoogleDriveFilesResponse = {
  imported: Array<{
    documentId: string;
    filename: string;
    title: string | null;
  }>;
  failed: Array<{
    fileId: string;
    name: string | null;
    error: string;
  }>;
};

@Injectable({ providedIn: 'root' })
export class DocumentsService {
  private readonly authService = inject(AuthService);
  private readonly atlasService = inject(AtlasService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly firestore = this.isBrowser ? getFirebaseFirestore() : null;
  private readonly storage = this.isBrowser ? getFirebaseStorage() : null;
  private readonly functions = this.isBrowser ? getFirebaseFunctions() : null;

  readonly documents = signal<DocumentItem[]>([]);
  readonly isLoading = signal(true);
  readonly isUploading = signal(false);
  readonly uploadError = signal<string | null>(null);
  readonly uploadProgress = signal<Record<string, number>>({});
  readonly knowledgeGapsCount = signal(0);
  readonly deleteError = signal<string | null>(null);
  readonly deletingDocumentIds = signal<Record<string, boolean>>({});

  readonly stats = computed(() => {
    const documents = this.documents();
    return {
      totalDocuments: documents.length,
      wikiPagesGenerated: documents.reduce(
        (sum, document) => sum + (document.wiki_pages_generated ?? 0),
        0,
      ),
      totalCitations: documents.reduce(
        (sum, document) => sum + (document.citation_count ?? 0),
        0,
      ),
      knowledgeGaps: this.knowledgeGapsCount(),
    };
  });

  constructor() {
    effect((onCleanup) => {
      const uid = this.authService.uid();
      const atlasId = this.atlasService.activeAtlasId();

      if (!this.firestore || !uid) {
        this.documents.set([]);
        this.isLoading.set(false);
        return;
      }

      this.isLoading.set(true);
      const documentsQuery = atlasId
        ? query(
            collection(this.firestore, 'documents'),
            where('user_id', '==', uid),
            where('atlas_id', '==', atlasId),
            where('visible', '==', true),
            orderBy('uploaded_at', 'desc'),
          )
        : query(
            collection(this.firestore, 'documents'),
            where('user_id', '==', uid),
            where('visible', '==', true),
            orderBy('uploaded_at', 'desc'),
          );

      const unsubscribe: Unsubscribe = onSnapshot(
        documentsQuery,
        (snapshot) => {
          this.documents.set(
            snapshot.docs.map((doc) => ({
              id: doc.id,
              ...(doc.data() as Omit<DocumentItem, 'id'>),
            })),
          );
          this.isLoading.set(false);
        },
        (error) => {
          console.error('[DocumentsService] onSnapshot error:', error);
          this.isLoading.set(false);
        },
      );

      onCleanup(() => unsubscribe());
    });

    effect((onCleanup) => {
      const uid = this.authService.uid();

      if (!this.firestore || !uid) {
        this.knowledgeGapsCount.set(0);
        return;
      }

      const gapsQuery = query(
        collection(this.firestore, 'queries'),
        where('user_id', '==', uid),
        where('knowledge_gap', '==', true),
      );

      const unsubscribe = onSnapshot(
        gapsQuery,
        (snapshot) => this.knowledgeGapsCount.set(snapshot.size),
        () => this.knowledgeGapsCount.set(0),
      );

      onCleanup(() => unsubscribe());
    });
  }

  /** A confirmed destination is mandatory. Let the recap form handle failures and retries. */
  async saveRecap(atlasId: string, cardId: string, text: string): Promise<void> {
    const atlas = this.atlasService.atlases().find(item => item.id === atlasId);
    if (!this.storage || !this.functions || !atlasId || !this.atlasService.isAtlasOwner(atlas) || !text.trim()) {
      throw new Error('Cannot upload to the selected Wiki.');
    }
    const filename = 'LivingWiki-recap-' + cardId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100) + '.txt';
    await this.uploadSingleFile(new File([text], filename, { type: 'text/plain' }), atlasId);
  }

  async uploadFiles(
    fileList: FileList | File[],
    options?: { atlasId?: string | null },
  ): Promise<void> {
    if (!this.functions || !this.storage) {
      return;
    }

    const files = Array.from(fileList).slice(0, 10);
    if (files.length === 0) {
      return;
    }

    this.isUploading.set(true);
    this.uploadError.set(null);

    try {
      for (const file of files) {
        await this.uploadSingleFile(file, options?.atlasId ?? this.atlasService.activeAtlasId());
      }
    } catch (error) {
      this.uploadError.set(this.authService.toFriendlyError(error));
    } finally {
      this.isUploading.set(false);
    }
  }

  async submitUrl(
    url: string,
    options?: { atlasId?: string | null },
  ): Promise<string> {
    this.isUploading.set(true);
    this.uploadError.set(null);

    try {
      return await this.queueUrlDocument(url, options);
    } catch (error) {
      this.uploadError.set(this.authService.toFriendlyError(error));
      throw error;
    } finally {
      this.isUploading.set(false);
    }
  }

  async importGoogleDriveFiles(
    files: GoogleDrivePickerFile[],
    accessToken: string,
  ): Promise<ImportGoogleDriveFilesResponse> {
    if (!this.functions) {
      throw new Error('Functions unavailable.');
    }

    const selectedFiles = files
      .map((file) => ({
        id: String(file.id ?? '').trim(),
        name: String(file.name ?? '').trim(),
        mimeType: String(file.mimeType ?? '').trim(),
        size: typeof file.size === 'number' && Number.isFinite(file.size) ? file.size : null,
      }))
      .filter((file) => file.id && file.name && file.mimeType)
      .slice(0, 10);

    if (selectedFiles.length === 0) {
      throw new Error('Choose at least one Google Drive file to import.');
    }

    this.isUploading.set(true);
    this.uploadError.set(null);

    try {
      const importGoogleDriveFiles = httpsCallable<
        {
          accessToken: string;
          files: Array<{ id: string; name: string; mimeType: string; size: number | null }>;
          atlasId: string | null;
        },
        ImportGoogleDriveFilesResponse
      >(this.functions, 'importGoogleDriveFiles');

      const { data } = await importGoogleDriveFiles({
        accessToken,
        files: selectedFiles,
        atlasId: this.atlasService.activeAtlasId(),
      });

      const imported = Array.isArray(data?.imported) ? data.imported : [];
      const failed = Array.isArray(data?.failed) ? data.failed : [];

      if (imported.length === 0) {
        const firstFailure = failed[0];
        throw new Error(firstFailure?.error || 'Google Drive import failed.');
      }

      if (failed.length > 0) {
        this.uploadError.set(
          `${failed.length} Google Drive ${failed.length === 1 ? $localize`file failed` : $localize`files failed`} to import.`,
        );
      }

      return { imported, failed };
    } catch (error) {
      this.uploadError.set(this.authService.toFriendlyError(error));
      throw error;
    } finally {
      this.isUploading.set(false);
    }
  }

  async queueUrlDocument(
    url: string,
    options?: { atlasId?: string | null },
  ): Promise<string> {
    if (!this.functions) {
      throw new Error('Functions unavailable.');
    }

    const submitUrlDocument = httpsCallable<
      { url: string; atlasId: string | null },
      SubmitUrlDocumentResponse
    >(this.functions, 'submitUrlDocument');

    const { data } = await submitUrlDocument({
      url,
      atlasId: options?.atlasId ?? this.atlasService.activeAtlasId(),
    });

    const documentId = String(data?.documentId ?? '').trim();
    if (!documentId) {
      throw new Error('Document queueing did not return a document id.');
    }

    return documentId;
  }

  async waitForDocumentTerminalState(
    documentId: string,
    onUpdate?: (document: DocumentItem) => void,
  ): Promise<DocumentItem> {
    const firestore = this.firestore;
    if (!firestore) {
      throw new Error('Firestore unavailable.');
    }

    return await new Promise<DocumentItem>((resolve, reject) => {
      const unsubscribe = onSnapshot(
        firestoreDoc(firestore, 'documents', documentId),
        (snapshot) => {
          if (!snapshot.exists()) {
            unsubscribe();
            reject(new Error('Queued document no longer exists.'));
            return;
          }

          const document = this.hydrateDocument({
            id: snapshot.id,
            ...(snapshot.data() as Record<string, unknown>),
          });
          onUpdate?.(document);

          if (
            document.status === 'indexed' ||
            document.status === 'failed' ||
            document.status === 'deleted'
          ) {
            unsubscribe();
            resolve(document);
          }
        },
        (error) => {
          unsubscribe();
          reject(error);
        },
      );
    });
  }

  async getDownloadUrl(document: DocumentItem): Promise<string | null> {
    if (!this.storage || !document.storage_path) {
      return null;
    }

    return getDownloadURL(ref(this.storage, document.storage_path));
  }

  async getAccessibleDownloadUrl(
    document: DocumentItem,
    options?: { atlasId?: string | null },
  ): Promise<string | null> {
    if (options?.atlasId || document.source_type === 'url') {
      if (!this.functions) {
        return null;
      }

      const getWikiSourceDocumentLink = httpsCallable<
        { documentId?: string | null; atlasId?: string | null; filename?: string | null },
        WikiSourceDocumentLinkResponse
      >(this.functions, 'getWikiSourceDocumentLink');

      const { data } = await getWikiSourceDocumentLink({
        documentId: document.id,
        atlasId: options?.atlasId ?? null,
        filename: document.title || document.filename || null,
      });

      return data?.url ?? null;
    }

    return this.getDownloadUrl(document);
  }

  async getPublicDocumentLink(atlasId: string, filename: string): Promise<string | null> {
    if (!this.functions) {
      return null;
    }

    const getWikiSourceDocumentLink = httpsCallable<
      { documentId?: string | null; atlasId?: string | null; filename?: string | null },
      WikiSourceDocumentLinkResponse
    >(this.functions, 'getWikiSourceDocumentLink');

    const { data } = await getWikiSourceDocumentLink({
      atlasId,
      filename,
      documentId: null,
    });

    return data?.url ?? null;
  }

  async getPublicAtlasDocuments(atlasId: string): Promise<DocumentItem[]> {
    if (!this.functions) {
      return [];
    }

    const getPublicAtlasDocuments = httpsCallable<
      { atlasId: string },
      PublicAtlasDocumentsResponse
    >(this.functions, 'getPublicAtlasDocuments');

    const { data } = await getPublicAtlasDocuments({ atlasId });
    return (data.documents ?? []).map((document) => this.hydrateDocument(document));
  }

  async deleteDocument(documentId: string): Promise<void> {
    if (!this.functions) {
      return;
    }

    this.deleteError.set(null);
    this.deletingDocumentIds.update((value) => ({ ...value, [documentId]: true }));

    try {
      const deleteDocument = httpsCallable<
        { documentId: string },
        DeleteDocumentResponse
      >(this.functions, 'deleteDocument');
      await deleteDocument({ documentId });
    } catch (error) {
      this.deleteError.set(this.authService.toFriendlyError(error));
      throw error;
    } finally {
      this.deletingDocumentIds.update((value) => {
        const next = { ...value };
        delete next[documentId];
        return next;
      });
    }
  }

  async deleteDocuments(documentIds: string[]): Promise<void> {
    const ids = Array.from(new Set(documentIds.map((value) => value.trim()).filter(Boolean)));
    if (ids.length === 0) {
      return;
    }

    this.deleteError.set(null);
    for (const documentId of ids) {
      await this.deleteDocument(documentId);
    }
  }

  private async uploadSingleFile(file: File, atlasId: string | null): Promise<void> {
    if (!this.functions || !this.storage) {
      return;
    }

    const prepareUpload = httpsCallable<
      { filename: string; mimeType: string; fileSize: number; atlasId: string | null },
      PrepareDocumentUploadResponse
    >(this.functions, 'prepareDocumentUpload');

    const { data } = await prepareUpload({
      filename: file.name,
      mimeType: file.type,
      fileSize: file.size,
      atlasId,
    });

    const storageRef = ref(this.storage, data.storagePath);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
      customMetadata: {
        documentId: data.documentId,
        originalFilename: file.name,
      },
    });

    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => this.updateUploadProgress(data.documentId, snapshot),
        (error) => reject(error),
        () => resolve(),
      );
    });

    this.uploadProgress.update((progress) => {
      const next = { ...progress };
      delete next[data.documentId];
      return next;
    });
  }

  private updateUploadProgress(
    documentId: string,
    snapshot: UploadTaskSnapshot,
  ): void {
    const percentage =
      snapshot.totalBytes > 0
        ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
        : 0;

    this.uploadProgress.update((progress) => ({
      ...progress,
      [documentId]: percentage,
    }));
  }

  private hydrateDocument(document: Record<string, unknown>): DocumentItem {
    return {
      ...(document as Omit<DocumentItem, 'id'>),
      id: String(document['id'] ?? ''),
      uploaded_at: this.hydrateTimestamp(document['uploaded_at']),
      indexed_at: this.hydrateTimestamp(document['indexed_at']),
      last_heartbeat_at: this.hydrateTimestamp(document['last_heartbeat_at']),
    };
  }

  private hydrateTimestamp(value: unknown): { toDate(): Date } | Date | null {
    if (!value) {
      return null;
    }
    if (value instanceof Date) {
      return value;
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
      return value as { toDate(): Date };
    }
    return null;
  }
}
