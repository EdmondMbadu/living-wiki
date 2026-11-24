import { Component, computed, inject, LOCALE_ID, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AccountMenuComponent } from '../account-menu/account-menu';
import {
  DEFAULT_INCREMENTAL_PAGE_SIZE,
  incrementalSlice,
  incrementalViewportNearEnd,
  nextIncrementalLimit,
} from '../incremental-pagination';
import { MobileMenuComponent } from '../mobile-menu/mobile-menu';
import { ThemeToggleComponent } from '../theme-toggle/theme-toggle';
import { WorkspaceSidebarComponent } from '../workspace-sidebar/workspace-sidebar';
import {
  videoLibraryItemIsCurrent,
  type VideoLibraryItem,
  type VideoLibraryVariant,
} from './video-library.models';
import { VideoLibraryService } from './video-library.service';
import { prepareShareLink, shareLinkUrl } from '../share-links';

type VideoLibrarySort = 'newest' | 'oldest' | 'title';
const VIDEO_LIBRARY_PAGE_SIZE = DEFAULT_INCREMENTAL_PAGE_SIZE;

@Component({
  selector: 'app-video-library',
  imports: [
    RouterLink,
    WorkspaceSidebarComponent,
    MobileMenuComponent,
    ThemeToggleComponent,
    AccountMenuComponent,
  ],
  templateUrl: './video-library.html',
  styleUrl: './video-library.css',
})
export class VideoLibraryComponent {
  readonly templateText = {
    message1: $localize`Board Trailer`,
    message2: $localize`Full video`,
    message3: $localize`Narrated`,
    message4: $localize`No narration`,
    message5: $localize`Preparing…`,
    message6: $localize`Share`,
    message7: $localize`YouTube, LinkedIn, Desktop`,
    message8: $localize`Create this version from the board`,
    message9: $localize`Deleting…`,
    message10: $localize`Delete video`,
    message11: $localize`format`,
    message12: $localize`formats`,
    message13: $localize`landscape`,
    message14: $localize`phone`,
    message15: $localize`Play `,
  };
  private readonly videoLibrary = inject(VideoLibraryService);
  private readonly router = inject(Router);
  private readonly localeId = inject(LOCALE_ID);

  readonly items = signal<VideoLibraryItem[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly search = signal('');
  readonly sort = signal<VideoLibrarySort>('newest');
  readonly selectedVideo = signal<VideoLibraryItem | null>(null);
  readonly selectedPlayerRatio = signal<'vertical' | 'landscape'>('vertical');
  readonly deleteCandidate = signal<VideoLibraryItem | null>(null);
  readonly deletingId = signal<string | null>(null);
  readonly sharingId = signal<string | null>(null);
  readonly visibleLimit = signal(VIDEO_LIBRARY_PAGE_SIZE);

  readonly visibleItems = computed(() => {
    const query = this.search().trim().toLowerCase();
    const filtered = query
      ? this.items().filter((item) => [item.sourceTitle, item.videoKind === 'trailer' ? 'board trailer teaser short' : 'full video', this.ratioLabel(item), item.narrationEnabled ? 'narration' : 'music only']
        .join(' ')
        .toLowerCase()
        .includes(query))
      : this.items();
    return [...filtered].sort((left, right) => {
      if (this.sort() === 'oldest') return left.generatedAt.localeCompare(right.generatedAt);
      if (this.sort() === 'title') return left.sourceTitle.localeCompare(right.sourceTitle);
      return right.generatedAt.localeCompare(left.generatedAt);
    });
  });
  readonly displayedItems = computed(() =>
    incrementalSlice(this.visibleItems(), this.visibleLimit()),
  );
  readonly hasMoreItems = computed(() =>
    this.displayedItems().length < this.visibleItems().length,
  );

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.visibleLimit.set(VIDEO_LIBRARY_PAGE_SIZE);
    try {
      this.items.set(await this.videoLibrary.loadItems());
    } catch (error) {
      console.error('Video library load failed', error);
      this.error.set($localize`My Videos could not be loaded. Check your connection and try again.`);
    } finally {
      this.loading.set(false);
    }
  }

  setSearch(value: string): void {
    this.search.set(value);
    this.visibleLimit.set(VIDEO_LIBRARY_PAGE_SIZE);
  }

  setSort(value: string): void {
    this.visibleLimit.set(VIDEO_LIBRARY_PAGE_SIZE);
    if (value === 'oldest' || value === 'title') {
      this.sort.set(value);
      return;
    }
    this.sort.set('newest');
  }

  onLibraryScroll(event: Event): void {
    const viewport = event.currentTarget as HTMLElement;
    if (incrementalViewportNearEnd(viewport.scrollHeight, viewport.scrollTop, viewport.clientHeight)) {
      this.showMoreItems();
    }
  }

  showMoreItems(): void {
    if (!this.hasMoreItems()) return;
    this.visibleLimit.update((current) => nextIncrementalLimit(current, VIDEO_LIBRARY_PAGE_SIZE));
  }

  play(item: VideoLibraryItem, ratio: 'vertical' | 'landscape' = 'vertical'): void {
    if (ratio === 'landscape' && !item.landscapeVariant) return;
    this.selectedVideo.set(item);
    this.selectedPlayerRatio.set(ratio);
  }

  closePlayer(): void {
    this.selectedVideo.set(null);
  }

  async openStudio(item: VideoLibraryItem): Promise<void> {
    if (!item.sourceAvailable) return;
    await this.router.navigate(['/boards', item.sourceId], { queryParams: { share: 'video' } });
  }

  selectPlayerRatio(ratio: 'vertical' | 'landscape'): void {
    const item = this.selectedVideo();
    if (!item || (ratio === 'landscape' && !item.landscapeVariant)) return;
    this.selectedPlayerRatio.set(ratio);
  }

  async share(item: VideoLibraryItem, ratio: 'vertical' | 'landscape' = 'vertical'): Promise<void> {
    if (this.sharingId()) return;
    const variant = this.videoVariant(item, ratio);
    if (!variant) return;
    this.sharingId.set(item.id);
    this.message.set(null);
    try {
      const response = await fetch(variant.videoUrl);
      if (!response.ok) throw new Error('The video file could not be loaded.');
      const blob = await response.blob();
      const extension = variant.mimeType.includes('webm') ? 'webm' : 'mp4';
      const file = new File([blob], this.videoFileName(item, ratio, extension), {
        type: variant.mimeType || blob.type || `video/${extension}`,
      });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ title: item.sourceTitle, files: [file] });
        this.message.set($localize`Video shared.`);
        return;
      }
      if (item.publicShareUrl && navigator.share) {
        await navigator.share({ title: item.sourceTitle, url: await prepareShareLink(this.publicShareUrlForVariant(item, ratio)) });
        this.message.set($localize`Video link shared.`);
        return;
      }
      this.downloadFile(file);
      this.message.set($localize`Video downloaded. Attach it in the app where you want to share it.`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        this.message.set($localize`Share cancelled.`);
      } else {
        this.message.set(error instanceof Error ? error.message : $localize`The video could not be shared.`);
      }
    } finally {
      this.sharingId.set(null);
    }
  }

  async download(item: VideoLibraryItem, ratio: 'vertical' | 'landscape' = 'vertical'): Promise<void> {
    this.message.set(null);
    const variant = this.videoVariant(item, ratio);
    if (!variant) {
      this.message.set($localize`That video size is not available yet. Regenerate the video to create it.`);
      return;
    }
    try {
      const response = await fetch(variant.videoUrl);
      if (!response.ok) throw new Error('The video file could not be loaded.');
      const blob = await response.blob();
      const extension = variant.mimeType.includes('webm') ? 'webm' : 'mp4';
      this.downloadFile(new File([blob], this.videoFileName(item, ratio, extension), {
        type: variant.mimeType || blob.type || `video/${extension}`,
      }));
      this.message.set(`${ratio === 'landscape' ? $localize`Landscape` : $localize`Phone`} video downloaded.`);
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : $localize`The video could not be downloaded.`);
    }
  }

  async downloadBoth(item: VideoLibraryItem): Promise<void> {
    if (!item.landscapeVariant) {
      await this.download(item, 'vertical');
      return;
    }
    this.message.set(null);
    try {
      const [verticalResponse, landscapeResponse] = await Promise.all([
        fetch(item.videoUrl),
        fetch(item.landscapeVariant.videoUrl),
      ]);
      if (!verticalResponse.ok || !landscapeResponse.ok) throw new Error('One of the video files could not be loaded.');
      const [verticalBlob, landscapeBlob] = await Promise.all([
        verticalResponse.blob(),
        landscapeResponse.blob(),
      ]);
      const verticalExtension = item.mimeType.includes('webm') ? 'webm' : 'mp4';
      const landscapeExtension = item.landscapeVariant.mimeType.includes('webm') ? 'webm' : 'mp4';
      this.downloadFile(new File([verticalBlob], this.videoFileName(item, 'vertical', verticalExtension), {
        type: item.mimeType || verticalBlob.type || `video/${verticalExtension}`,
      }));
      this.downloadFile(new File([landscapeBlob], this.videoFileName(item, 'landscape', landscapeExtension), {
        type: item.landscapeVariant.mimeType || landscapeBlob.type || `video/${landscapeExtension}`,
      }));
      this.message.set($localize`Phone and Landscape videos downloaded.`);
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : $localize`The videos could not be downloaded.`);
    }
  }

  async copyPublicLink(item: VideoLibraryItem): Promise<void> {
    if (!item.publicShareUrl) {
      this.message.set($localize`Publish this video from Board Studio to create a public video link.`);
      return;
    }
    try {
      const url = await prepareShareLink(item.publicShareUrl);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = url;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        const copied = document.execCommand('copy');
        textArea.remove();
        if (!copied) throw new Error('Copy was blocked.');
      }
      this.message.set($localize`Public video link copied.`);
    } catch {
      this.message.set($localize`The link could not be copied. Select the address and copy it manually.`);
    }
  }

  requestDelete(item: VideoLibraryItem): void {
    this.deleteCandidate.set(item);
  }

  publicLinkUrl(item: VideoLibraryItem): string {
    return shareLinkUrl(item.publicShareUrl);
  }

  closeDelete(): void {
    if (!this.deletingId()) this.deleteCandidate.set(null);
  }

  async confirmDelete(): Promise<void> {
    const item = this.deleteCandidate();
    if (!item || this.deletingId()) return;
    this.deletingId.set(item.id);
    this.message.set(null);
    try {
      await this.videoLibrary.deleteItem(item);
      this.items.update((items) => items.filter((candidate) => candidate.id !== item.id));
      if (this.selectedVideo()?.id === item.id) this.selectedVideo.set(null);
      this.deleteCandidate.set(null);
      this.message.set($localize`Video deleted from My Videos.`);
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : $localize`The video could not be deleted.`);
    } finally {
      this.deletingId.set(null);
    }
  }

  isCurrent(item: VideoLibraryItem): boolean {
    return videoLibraryItemIsCurrent(item);
  }

  ratioLabel(item: VideoLibraryItem): string {
    if (item.ratio === 'square') return 'Square · 1:1';
    if (item.ratio === 'landscape') return 'Landscape · 16:9';
    return 'Vertical · 9:16';
  }

  formatCount(item: VideoLibraryItem): number {
    return item.landscapeVariant ? 2 : 1;
  }

  videoVariant(item: VideoLibraryItem, ratio: 'vertical' | 'landscape'): VideoLibraryVariant | null {
    if (ratio === 'landscape') return item.landscapeVariant;
    return {
      videoUrl: item.videoUrl,
      storagePath: item.storagePath,
      publicStoragePath: item.publicStoragePath,
      mimeType: item.mimeType,
      ratio: item.ratio,
      durationSeconds: item.durationSeconds,
      renderVersion: item.renderVersion,
      generatedAt: item.generatedAt,
    };
  }

  updatedLabel(item: VideoLibraryItem): string {
    const date = new Date(item.generatedAt);
    if (!Number.isFinite(date.getTime())) return 'Saved recently';
    const deltaSeconds = Math.round((date.getTime() - Date.now()) / 1000);
    const absolute = Math.abs(deltaSeconds);
    const formatter = new Intl.RelativeTimeFormat(this.localeId, { numeric: 'auto' });
    if (absolute < 60) return formatter.format(deltaSeconds, 'second');
    if (absolute < 3600) return formatter.format(Math.round(deltaSeconds / 60), 'minute');
    if (absolute < 86400) return formatter.format(Math.round(deltaSeconds / 3600), 'hour');
    if (absolute < 604800) return formatter.format(Math.round(deltaSeconds / 86400), 'day');
    return new Intl.DateTimeFormat(this.localeId, { dateStyle: 'medium' }).format(date);
  }

  durationLabel(item: VideoLibraryItem): string {
    if (!item.durationSeconds) return '';
    const total = Math.max(0, Math.round(item.durationSeconds));
    const minutes = Math.floor(total / 60);
    const seconds = `${total % 60}`.padStart(2, '0');
    return `${minutes}:${seconds}`;
  }

  private downloadFile(file: File): void {
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private safeFileName(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
      || 'livingwiki-video';
  }

  private videoFileName(item: VideoLibraryItem, ratio: 'vertical' | 'landscape', extension: string): string {
    const kind = item.videoKind === 'trailer' ? 'trailer' : 'full';
    const size = ratio === 'landscape' ? 'landscape-16x9' : 'phone-9x16';
    return `${this.safeFileName(item.sourceTitle)}-${kind}-${size}.${extension}`;
  }

  private publicShareUrlForVariant(item: VideoLibraryItem, ratio: 'vertical' | 'landscape'): string {
    if (ratio !== 'landscape' || !item.publicShareUrl) return item.publicShareUrl;
    try {
      const url = new URL(item.publicShareUrl);
      url.searchParams.set('format', 'landscape');
      return url.toString();
    } catch {
      return item.publicShareUrl;
    }
  }
}
