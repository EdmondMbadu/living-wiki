import { Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import type {
  AlterEgoCredential,
  AlterEgoProfile,
  AlterEgoSettings,
  AlterEgoTurn,
} from '../../../functions/src/alter-ego-model';
export interface AlterEgoView {
  status: string;
  profile: AlterEgoProfile | null;
  emailStatus: string;
  error: string;
  expiresAt: string;
  publicationStatus?: string;
  removalUrl?: string;
  shareUrl?: string;
  boardId?: string;
  turns?: AlterEgoTurn[];
  questionIndex: number;
  settings: AlterEgoSettings;
  images?: {
    front: string;
    back: string;
    combined: string;
  };
}
@Injectable({ providedIn: 'root' })
export class AlterEgoService {
  async call<T>(name: string, data: unknown): Promise<T> {
    const functions = getFirebaseFunctions();
    if (!functions) throw new Error('This experience is unavailable in this browser.');
    return (await httpsCallable<unknown, T>(functions, name, { timeout: 125000 })(data)).data;
  }
  create(boardId: string, cardId: string, name: string, photo: string, publicationConsent = false) {
    return this.call<
      AlterEgoCredential & {
        question: string;
        settings: AlterEgoSettings;
      }
    >('createAlterEgoSession', { boardId, cardId, name, photo, consent: true, consentVersion: 1, publicationConsent, publicationConsentVersion: 1 });
  }
  ask(credential: AlterEgoCredential, answer: string, requestId: string, language = 'en') {
    return this.call<{
      answer: string;
      complete: boolean;
      questionIndex: number;
    }>('askAlterEgo', { ...credential, answer, requestId, language });
  }
  complete(credential: AlterEgoCredential, email: string, turns: AlterEgoTurn[], language = 'en') {
    return this.call<{
      status: string;
      profile?: AlterEgoProfile;
    }>('completeAlterEgoInterview', { ...credential, email, turns, language });
  }
  save(credential: AlterEgoCredential, turns: AlterEgoTurn[]) {
    return this.call<{
      saved: boolean;
      missingQuestions: string[];
    }>('saveAlterEgoInterview', { ...credential, turns });
  }
  read(credential: AlterEgoCredential, includeImages = false, includeInterview = false) {
    return this.call<AlterEgoView>('readAlterEgoSession', {
      ...credential,
      includeImages,
      includeInterview,
    });
  }
  delete(credential: AlterEgoCredential) {
    return this.call('deleteAlterEgoSession', credential);
  }
  retryEmail(credential: AlterEgoCredential) {
    return this.call('retryAlterEgoEmail', credential);
  }
}
