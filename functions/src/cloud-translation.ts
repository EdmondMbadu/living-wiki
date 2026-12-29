import { getApp } from 'firebase-admin/app';
import { logger } from 'firebase-functions';
import type { BoardTranslationLanguage, BoardTranslationSegment } from './board-translation';

type Translator = (group: BoardTranslationSegment[], language: BoardTranslationLanguage) => Promise<BoardTranslationSegment[]>;

/** Keep the fallback inside a batch. Never retry completed batches or a failed cache write. */
export function withTranslationBackup(primary: Translator, backup: Translator, now = Date.now): Translator {
  let retryAfter = 0;
  return async (group, language) => {
    if (now() >= retryAfter) {
      try {
        return await primary(group, language);
      } catch (error) {
        const status = (error as {status?: number})?.status;
        if (!status || ![402, 408, 429, 500, 502, 503, 504].includes(status)) throw error;
        // Avoid hitting a depleted account on every batch of every board.
        if (now() >= retryAfter) logger.warn('Using Cloud Translation for board text.', {status, language});
        retryAfter = Math.max(retryAfter, now() + (status === 402 ? 300_000 : 30_000));
      }
    }
    return backup(group, language);
  };
}

async function translateText(contents: string[], language: BoardTranslationLanguage): Promise<string[]> {
  const { projectId, credential } = getApp().options;
  const project = projectId || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if (!credential || !project) throw new Error('Cloud Translation is not configured.');
  const {access_token} = await credential.getAccessToken();
  const response = await fetch('https://translation.googleapis.com/v3/projects/' + project + '/locations/global:translateText', {
    method: 'POST',
    headers: {authorization: 'Bearer ' + access_token, 'content-type': 'application/json', 'x-goog-user-project': project},
    // Auto-detect each entry independently so multilingual boards still work.
    body: JSON.stringify({contents, mimeType: 'text/plain', targetLanguageCode: language === 'zh' ? 'zh-CN' : language}),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Cloud Translation returned HTTP ' + response.status);
  const data = await response.json() as {translations?: {translatedText?: string}[]};
  return data.translations?.map(item => item?.translatedText ?? '') ?? [];
}

// Keep addresses, template fields and paragraph boundaries out of the translator.
// Plain text stays plain text, including any authored markup.
const protectedText = /(\r\n?|\n|\{\{[a-z_]+\}\}|\{[^{}\r\n]+\}|(?:https?:\/\/|www\.)[^\s<>]+|\/\/\/[\p{L}\p{M}.-]+|[\w.+-]+@[\w.-]+\.\w+|[@#][\p{L}\p{M}\p{N}_-]+)/giu;

export async function translateWithCloud(
  group: BoardTranslationSegment[],
  language: BoardTranslationLanguage,
  send = translateText,
): Promise<BoardTranslationSegment[]> {
  const contents: string[] = [];
  const fields = group.map(({text}) => text.split(protectedText).map((part, index) => {
    if (index % 2 || !/\p{L}/u.test(part)) return part;
    const value = part.trim();
    const start = part.indexOf(value);
    return {index: contents.push(value) - 1, before: part.slice(0, start), after: part.slice(start + value.length)};
  }));
  const results: string[] = [];
  // Normal groups contain at most twelve fields. A long multiline field can
  // produce more than the API limit of 1024 individual strings.
  for (let start = 0; start < contents.length; start += 1024) {
    const batch = contents.slice(start, start + 1024);
    const translated = await send(batch, language);
    if (translated.length !== batch.length || translated.some(text => typeof text !== 'string' || !text.trim())) {
      throw new Error('Cloud Translation returned an incomplete batch.');
    }
    results.push(...translated);
  }
  return group.map(({key}, index) => ({
    key,
    text: fields[index].map(part => typeof part === 'string'
      ? part : part.before + results[part.index].trim() + part.after).join(''),
  }));
}
