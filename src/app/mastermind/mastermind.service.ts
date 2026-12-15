import { Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import type {
  ReviewCredential,
  ReviewPassage,
  ReviewProgress,
  ReviewView,
} from '../../../functions/src/mastermind-model';

type AdvanceResult = { view?: ReviewView };

export async function consumeReviewProgress(
  response: { stream: AsyncIterable<ReviewProgress>; data: Promise<AdvanceResult> },
  report: (update: ReviewProgress) => void,
) {
  // Firebase can reject both promises on the same network error. Always observe both.
  const [result] = await Promise.all([
    response.data,
    (async () => {
      for await (const update of response.stream) report(update);
    })(),
  ]);
  return result;
}
@Injectable({ providedIn: 'root' })
export class MastermindService {
  async call<T>(action: string, data: object = {}): Promise<T> {
    const functions = getFirebaseFunctions();
    if (!functions) throw new Error('Reviews are available in your browser.');
    return (
      await httpsCallable<object, T>(functions, 'mastermindReview', {
        timeout: ['email', 'emailStatus', 'sources'].includes(action) ? 15000 : 125000,
      })({
        ...data,
        action,
      })
    ).data;
  }
  async read(c: ReviewCredential, initial?: ReviewView) {
    const first = initial || (await this.call<ReviewView>('read', c));
    let cursor = first.nextCursor;
    const turns = [...first.turns];
    while (cursor !== null) {
      const next = await this.call<ReviewView>('read', { ...c, cursor });
      turns.push(...next.turns);
      cursor = next.nextCursor;
    }
    return { ...first, turns, nextCursor: null };
  }
  async advance(c: ReviewCredential, cardId?: string, report?: (update: ReviewProgress) => void) {
    const action = cardId ? 'enter' : 'ingest';
    const payload = { ...c, ...(cardId ? { cardId } : {}), returnView: true };
    let result: AdvanceResult;
    if (
      report &&
      typeof ReadableStream !== 'undefined' &&
      typeof AbortSignal.timeout === 'function'
    ) {
      const functions = getFirebaseFunctions();
      if (!functions) throw new Error('Reviews are available in your browser.');
      const callable = httpsCallable<object, AdvanceResult, ReviewProgress>(
        functions,
        'mastermindReview',
      );
      const signal = AbortSignal.timeout(125000);
      try {
        const response = await callable.stream({ ...payload, action }, { signal });
        result = await consumeReviewProgress(response, report);
      } catch (error) {
        if (signal.aborted || error instanceof TypeError)
          throw Object.assign(new Error('Review status could not be confirmed.'), {
            code: 'functions/unavailable',
          });
        throw error;
      }
    } else {
      result = await this.call<AdvanceResult>(action, payload);
    }
    return this.read(c, result.view);
  }
  sources(c: ReviewCredential) {
    return this.call<{ passages: ReviewPassage[] }>('sources', c);
  }
  ask(
    c: ReviewCredential,
    cardId: string,
    question: string,
    requestId: string,
    handoff: unknown = [],
  ) {
    return this.call<{ answer: string; citations?: string[] }>('ask', {
      ...c,
      cardId,
      question,
      requestId,
      handoff,
    });
  }
  lookup(c: ReviewCredential, cardId: string, question: string, nonce: string) {
    return this.call('lookup', { ...c, cardId, question, nonce });
  }
  voice(
    c: ReviewCredential,
    nonce: string,
    conversationId: string,
    ended = false,
    background = false,
  ) {
    return this.call('voice', { ...c, nonce, conversationId, ended, background });
  }
  async upload(file: File, url: string, progress: (n: number) => void, signal: AbortSignal) {
    const size = 8 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += size) {
      const end = Math.min(offset + size, file.size);
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest(),
          abort = () => xhr.abort();
        if (signal.aborted) {
          reject(new Error('Upload cancelled.'));
          return;
        }
        signal.addEventListener('abort', abort, { once: true });
        xhr.open('PUT', url);
        xhr.timeout = 120000;
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.setRequestHeader('Content-Range', `bytes ${offset}-${end - 1}/${file.size}`);
        xhr.upload.onprogress = (e) =>
          progress(Math.min(99, Math.round(((offset + e.loaded) / file.size) * 100)));
        const done = () => signal.removeEventListener('abort', abort);
        xhr.onload = () => {
          done();
          const complete = xhr.status >= 200 && xhr.status < 300;
          if (end === file.size ? complete : xhr.status === 308) resolve();
          else reject(new Error('Upload interrupted. Please retry your upload.'));
        };
        xhr.onerror = xhr.ontimeout = () => {
          done();
          reject(new Error('Upload interrupted. Check your connection and retry.'));
        };
        xhr.onabort = () => {
          done();
          reject(new Error('Upload cancelled.'));
        };
        xhr.send(file.slice(offset, end));
      });
    }
    progress(100);
  }
}
