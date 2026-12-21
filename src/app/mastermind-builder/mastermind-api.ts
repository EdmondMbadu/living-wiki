import { InjectionToken } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import type { BuilderResult } from '../../../functions/src/mastermind-builder-types';

// Checking an existing draft never needs the long timeout used by generation.
export const BUILDER_API = new InjectionToken('Mastermind creator', {
  providedIn: 'root',
  factory: () => {
    const request = (timeout: number) =>
      httpsCallable<Record<string, unknown>, BuilderResult>(getFirebaseFunctions(), 'mastermindBuilder', { timeout });
    const check = request(20000);
    const generate = request(155000);
    return (data: Record<string, unknown>) =>
      (data['action'] === 'list' || data['action'] === 'status' ? check : generate)(data);
  },
});
