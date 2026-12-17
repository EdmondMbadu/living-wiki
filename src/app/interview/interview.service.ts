import type { CommunityReport } from '../../../functions/src/community-summary-model';
import { Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import type {
  InterviewCredential,
  Discussion,
  InterviewSettings,
  InterviewSummary,
  InterviewTurn,
  SavedResponse,
  QuestionTotals,
} from '../../../functions/src/interview-model';
export type InterviewView = {
  sessionId: string;
  revision?: number;
  discussion?: Discussion;
  serverTime?: number;
  responses?: Record<string, SavedResponse>;
  status: 'draft' | 'submitted';
  name: string;
  email: string;
  title: string;
  settings: InterviewSettings;
  questionIndex: number;
  questionVersion: string;
  turnCount: number;
  summary: InterviewSummary | null;
  summaryState: string;
  emailStatus: string;
  emailError: string;
  createdAt: string;
  submittedAt: string;
  expiresAt: string;
  transcriptStatus: string;
  language: string;
  turns: InterviewTurn[];
  nextCursor: number | null;
};
export type InterviewReport = {
  community?: CommunityReport | null;
  canManageCommunity?: boolean;
  title: string;
  boardTitle: string;
  state: string;
  aggregate: null | {
    text: string;
    interviews: number;
    updatedAt: string;
    questionVersions: string[];
    themes: Array<{ label: string; count: number; sessionIds: string[] }>;
  };
  stats: { started: number; submitted: number; inProgress: number; recapSent: number };
  questionTotals?: QuestionTotals[];
  rows: InterviewView[];
  nextCursor: string | null;
};
@Injectable({ providedIn: 'root' })
export class InterviewService {
  async call<T>(action: string, data: object = {}): Promise<T> {
    const functions = getFirebaseFunctions();
    if (!functions) throw new Error('Interview tools are available in your browser.');
    return (
      await httpsCallable<object, T>(functions, 'interviewCard', { timeout: 125000 })({
        ...data,
        action,
      })
    ).data;
  }
  open(boardId: string, cardId: string) {
    return this.call<{ settings: InterviewSettings; atlasId: string; version: string; communityNoticeVersion?: number }>('open', {
      boardId,
      cardId,
    });
  }
  async narration(
    boardId: string,
    cardId: string,
    version: string,
    closing?: InterviewCredential,
    questionId?: string,
  ) {
    const { audio } = await this.call<{ audio: string }>('audio', {
      boardId,
      cardId,
      version,
      part: questionId ? 'discussion' : closing ? 'closing' : 'intro',
      ...(questionId ? { questionId } : {}),
      ...closing,
    });
    if (!audio) throw new Error('Recording unavailable');
    return 'data:audio/mpeg;base64,' + audio;
  }
  create(boardId: string, cardId: string, name: string, language: string, version: string, communityConsentVersion?: number) {
    return this.call<InterviewCredential & { settings: InterviewSettings; name: string }>(
      'create',
      { boardId, cardId, name, language, version, consent: true, consentVersion: 1, ...(communityConsentVersion ? {communityConsentVersion} : {}) },
    );
  }
  read(credential: InterviewCredential, cursor?: number | null) {
    return this.call<InterviewView>('read', { ...credential, cursor });
  }
  async readAll(credential: InterviewCredential) {
    const first = await this.read(credential);
    let cursor = first.nextCursor;
    const turns = [...first.turns];
    while (cursor !== null) {
      const next = await this.read(credential, cursor);
      if (next.revision !== first.revision)
        throw new Error('The interview changed while opening. Please refresh.');
      turns.push(...next.turns);
      cursor = next.nextCursor;
    }
    return { ...first, turns, nextCursor: null };
  }
  ask(
    credential: InterviewCredential,
    answer: string,
    requestId: string,
    skip = false,
    questionId?: string,
  ) {
    return this.call<{
      answer: string;
      agentTurnId: string;
      userTurnId: string;
      questionIndex: number;
      complete: boolean;
    }>('ask', { ...credential, answer, requestId, skip, ...(questionId ? { questionId } : {}) });
  }
  append(credential: InterviewCredential, turns: InterviewTurn[], nonce = '') {
    return this.call('append', { ...credential, turns, nonce });
  }
  voice(credential: InterviewCredential, nonce: string, conversationId: string, ended = false) {
    return this.call('voice', { ...credential, nonce, conversationId, ended });
  }
  language(credential: InterviewCredential, language: string) {
    return this.call('language', { ...credential, language });
  }
  prepare(credential: InterviewCredential) {
    return this.call<{ summary: InterviewSummary }>('prepare', credential);
  }
  submit(credential: InterviewCredential, name: string, email: string, revision?: number) {
    return this.call<{ submitted: boolean; alreadySubmitted?: boolean }>('submit', {
      ...credential,
      name,
      email,
      emailConsent: !!email,
      revision,
    });
  }
  correction(credential: InterviewCredential, text: string, requestId: string) {
    return this.call('correction', { ...credential, text, requestId });
  }
}
