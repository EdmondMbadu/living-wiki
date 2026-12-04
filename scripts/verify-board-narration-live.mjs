// Explicit live check: may generate billable speech, but never edits the board.
// Uses an anonymous visitor so owner permissions cannot hide public playback bugs.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, doc, getDoc, terminate } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { canonicalCardNarration } from '../functions/lib/card-narration.js';
import { orderedStoredTourHandoffCards, effectiveStoredTourHandoffText } from '../functions/lib/tour-handoff.js';
import { normalizeNarrationSpeechText } from '../functions/lib/stack-video-narration.js';

const [boardId, reportPath, ...flags] = process.argv.slice(2);
assert(/^[A-Za-z0-9_-]{8,128}$/.test(boardId ?? ''),
  'Usage: node scripts/verify-board-narration-live.mjs BOARD_ID [REPORT_PATH] [--decode]');
assert(flags.every(flag => flag === '--decode'), 'Unknown verification flag.');
const decode = flags.includes('--decode');
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const ffmpeg = decode ? require('ffmpeg-static') : null;
const runtime = { window: {} };
runInNewContext(await readFile(new URL('../public/runtime-config.js', import.meta.url), 'utf8'), runtime);
const config = runtime.window.__LIVING_ATLAS_CONFIG__?.firebase;
assert.equal(config?.projectId, 'living-atlas-7622a');
const app = initializeApp(config, 'board-narration-verification');
const db = getFirestore(app);
const speech = httpsCallable(getFunctions(app, 'us-central1'), 'synthesizeChatAnswerSpeech', { timeout: 120_000 });
const results = [];
try {
  const snapshot = await getDoc(doc(db, 'boards', boardId));
  assert(snapshot.exists(), 'Board must be publicly readable.');
  const board = snapshot.data();
  assert(['public', 'unlisted'].includes(board.visibility));
  const cards = board.cards.filter(card => !card.authorOnly);
  const tour = ['walking-tour', 'driving-tour'].includes(board.kind);
  const ordered = tour ? orderedStoredTourHandoffCards(cards) : cards;
  const frames = ordered.flatMap((item, index) => {
    const card = cards.find(card => card.id === item.id);
    const stop = { kind: 'card', card, text: card.tour?.guideScript || canonicalCardNarration(card) };
    return tour && index < ordered.length - 1
      ? [stop, { kind: 'handoff', card, text: effectiveStoredTourHandoffText(item, ordered[index + 1],
          board.kind === 'driving-tour' ? 'driving' : 'walking', 'en') }]
      : [stop];
  });
  for (const frame of frames) {
    const start = Date.now();
    const result = { kind: frame.kind, cardId: frame.card.id, title: frame.card.title };
    try {
      assert(frame.text?.trim(), 'Frame must have narration.');
      const narratorVoiceId = (!board.team_id && frame.card.narratorVoiceId) || board.stackNarratorVoiceId || 'warm-storyteller';
      const text = frame.text.slice(0, 4000);
      const { data } = await speech({ boardId, cardId: frame.card.id, text, narratorVoiceId,
        mode: 'tour', contentLanguage: 'en', anonymousVisitorId: 'livingwiki-narration-verification' });
      assert.equal(data.provider, 'elevenlabs');
      assert.equal(data.narratorVoiceId, narratorVoiceId, 'Must keep the selected narrator.');
      assert.equal(data.speechText, normalizeNarrationSpeechText(text));
      assert(data.audioUrl, 'Clip URL must be present.');
      const response = await fetch(data.audioUrl, { headers: { Range: 'bytes=0-127' }, signal: AbortSignal.timeout(30_000) });
      assert(response.ok, `Audio download returned ${response.status}`);
      assert.match(response.headers.get('content-type') ?? '', /audio\/mpeg/);
      const bytes = new Uint8Array(await response.arrayBuffer());
      assert(bytes.length > 10, 'Audio must not be empty.');
      assert(new TextDecoder().decode(bytes.slice(0, 3)) === 'ID3'
        || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0), 'Must contain MP3 audio.');
      if (decode) {
        const fullResponse = await fetch(data.audioUrl, { signal: AbortSignal.timeout(30_000) });
        assert(fullResponse.ok, `Full audio download returned ${fullResponse.status}`);
        const fullAudio = Buffer.from(await fullResponse.arrayBuffer());
        const decoded = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-xerror', '-i', 'pipe:0', '-f', 'null', '-'],
          { input: fullAudio, timeout: 30_000, encoding: 'utf8', maxBuffer: 1024 * 1024 });
        assert.ifError(decoded.error);
        assert.equal(decoded.status, 0, `Audio must decode completely: ${decoded.stderr}`);
        Object.assign(result, { fullyDecoded: true, audioBytes: fullAudio.length });
      }
      Object.assign(result, { passed: true, cached: data.cached, narratorVoiceId,
        rangeStatus: response.status, durationMs: Date.now() - start });
    } catch (error) {
      Object.assign(result, { passed: false, code: error.code, error: error.message, durationMs: Date.now() - start });
    }
    results.push(result);
    console.log(JSON.stringify(result));
  }
  if (reportPath) await writeFile(reportPath, JSON.stringify({ boardId, checkedAt: new Date().toISOString(), results }, null, 2));
  assert(results.length > 0 && results.every(result => result.passed), 'At least one narration frame failed.');
} finally {
  await terminate(db);
  await deleteApp(app);
}
