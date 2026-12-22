import { AsyncLocalStorage } from 'node:async_hooks';
import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';
import { getApp } from 'firebase-admin/app';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebase';

export const mastermindModel = 'gemini-3.1-flash-lite';
export function vertexClient() {
  return new GoogleGenAI({
    vertexai: true,
    location: 'global',
    project: process.env.GCLOUD_PROJECT || getApp().options.projectId,
    httpOptions: { timeout: 90000, retryOptions: { attempts: 1 } },
  });
}

// The marker and counters live outside editable atlas and board records. Keep the
// provider switch local to this request, even on a concurrent functions instance.
const context = new AsyncLocalStorage<boolean>();
export const useMastermindModel = () => context.getStore() === true;
export function vertexParams(input: GenerateContentParameters): GenerateContentParameters {
  if (!useMastermindModel()) return input;
  const config = { ...input.config };
  delete config.thinkingConfig;
  config.maxOutputTokens = Math.min(config.maxOutputTokens || 4096, 8192);
  return { ...input, config, model: mastermindModel };
}

export async function reserveUsage(key: string, category: 'plans' | 'answers' | 'reviews' | 'drafts', units: number) {
  const limit = { plans: 20, answers: 500, reviews: 100, drafts: 5 }[category];
  const date = new Date().toISOString().slice(0, 10);
  const ref = db.collection('mastermind_usage').doc(date + '-' + key);
  await db.runTransaction(async (tx) => {
    const used = Number((await tx.get(ref)).get(category) || 0);
    if (used + units > limit)
      throw new HttpsError(
        'resource-exhausted',
        'This would exceed the daily limit of ' +
          limit +
          ' ' +
          category +
          '. Try a smaller group or return after midnight UTC.',
      );
    tx.set(ref, { [category]: used + units }, { merge: true });
  });
}

export async function withGeneratedAvatar<T>(
  atlasId: string | undefined | null,
  action: () => Promise<T>,
  category: 'answers' | 'reviews' = 'answers',
  owner?: string,
) {
  if (!atlasId?.startsWith('mm_') || !/^mm_[a-zA-Z0-9_-]{10,100}$/.test(atlasId)) return action();
  const marker = await db.collection('mastermind_generated').doc(atlasId).get();
  if (!marker.exists) return action();
  if (owner && marker.get('uid') !== owner)
    throw new HttpsError('permission-denied', 'This avatar belongs to a different account.');
  await reserveUsage('board-' + marker.get('boardId'), category, 1);
  return context.run(true, action);
}

export function eligible(profile: FirebaseFirestore.DocumentData) {
  const plan = String(profile.pricingPlan || profile.pricing_plan || '')
    .trim()
    .toLowerCase();
  const status = String(profile.subscriptionStatus || profile.subscription_status || '')
    .trim()
    .toLowerCase();
  if (
    profile.role !== 'admin' &&
    !(
      ['creator', 'personal_plus', 'explorer', 'lifetime'].includes(plan) &&
      ['active', 'trialing', 'paid'].includes(status)
    )
  ) {
    throw new HttpsError(
      'permission-denied',
      'A plan with private Wiki creation is required for this feature.',
    );
  }
}
