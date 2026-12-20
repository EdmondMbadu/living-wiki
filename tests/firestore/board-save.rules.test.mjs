import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

const projectId = 'demo-living-wiki';
const ownerUid = 'board-owner';
let testEnvironment;
const boardContentLimits = JSON.parse(await readFile(new URL('../../functions/src/board-content-limits.json', import.meta.url), 'utf8'));
const voiceCatalog = JSON.parse(await readFile(new URL('../../functions/src/stack-narrator-voices.json', import.meta.url), 'utf8'));
const libraryVoiceCatalog = JSON.parse(await readFile(new URL('../../functions/src/stack-library-voices.json', import.meta.url), 'utf8'));
const firestoreRules = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8');
const videoPersistenceSource = await readFile(new URL('../../src/app/boards/board-video-persistence.ts', import.meta.url), 'utf8');
const { boardVideoMetadataPatch } = await import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(
  videoPersistenceSource, { compilerOptions: { module: ts.ModuleKind.ES2022 } },
).outputText).toString('base64')}`);
const studioPersistenceSource = await readFile(new URL('../../src/app/boards/board-studio-persistence.ts', import.meta.url), 'utf8');
const { boardDetailsPatch, boardStudioPatch, boardAudioPreferencePatch, boardVoicePreferencePatch } = await import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(
  studioPersistenceSource, { compilerOptions: { module: ts.ModuleKind.ES2022 } },
).outputText).toString('base64')}`);

test('Firestore accepts every narrator voice offered by the app', () => {
  const match = firestoreRules.match(/function isValidStackNarratorVoiceId\(value\) \{\s*return value in \[([\s\S]*?)\]/);
  assert.ok(match, 'narrator voice rule allowlist exists');
  const allowed = [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
  const libraryMatch = firestoreRules.match(/value\.matches\('\^shared-\('\s*\+([\s\S]*?)\)\$'\)/);
  assert.ok(libraryMatch, 'shared voice rule matches only exact provider IDs');
  const libraryIds = libraryMatch[1].replace(/['+\s]/g, '').split('|');
  assert.deepEqual(libraryIds.sort(), libraryVoiceCatalog.map((voice) => voice.providerVoiceId).sort());
  assert.deepEqual(allowed.sort(), [...voiceCatalog.map((voice) => voice.id), 'personal-voice'].sort());
});

function personalWizardBoard(overrides = {}) {
  return {
    id: 'wizard-board-1',
    owner_user_id: ownerUid,
    owner_public_slug: 'board-owner',
    owner_display_name: 'Board Owner',
    owner_photo_url: '',
    owner_profile_icon: 'person',
    owner_profile_picture_type: 'icon',
    visibility: 'public',
    kind: 'standard',
    sortOrder: 0,
    title: 'My saved board',
    description: 'A board created through the wizard.',
    backNote: 'Created with LivingWiki.',
    icon: 'space_dashboard',
    tone: 'teal',
    imageUrl: '',
    logoUrl: '',
    logoLinkUrl: '',
    stackCtaLabel: '',
    stackCtaUrl: '',
    socialVideoUrl: '',
    socialVideoMimeType: '',
    socialVideoUpdatedAt: '',
    socialVideoRatio: 'vertical',
    socialVideoClosingHeadline: 'Keep exploring',
    socialVideoClosingMessage: 'Open the full board',
    socialVideoClosingShowQrCode: true,
    socialVideoClosingImage: 'cover',
    socialVideoClosingCustomImageUrl: '',
    socialVideoClosingDurationSeconds: 3,
    narrationSecondsPerCard: 30,
    stickers: [],
    cards: [],
    created_at_iso: '2026-08-12T00:00:00.000Z',
    updated_at_iso: '2026-08-12T00:00:00.000Z',
    server_updated_at: serverTimestamp(),
    ...overrides,
  };
}

function publicBoardCollection(overrides = {}) {
  return {
    id: 'collection-1',
    slug: 'favorite-places',
    owner_user_id: ownerUid,
    owner_public_slug: 'board-owner',
    owner_display_name: 'Board Owner',
    owner_photo_url: '',
    owner_profile_icon: 'person',
    owner_profile_picture_type: 'icon',
    visibility: 'public',
    title: 'Favorite Places',
    description: 'A hand-picked set of public boards.',
    board_ids: ['wizard-board-1'],
    created_at_iso: '2026-08-13T00:00:00.000Z',
    updated_at_iso: '2026-08-13T00:00:00.000Z',
    server_updated_at: serverTimestamp(),
    ...overrides,
  };
}

function personalWizardDraft(overrides = {}) {
  return {
    id: 'media-draft-1',
    owner_user_id: ownerUid,
    mode: 'describe',
    target_board_id: 'new',
    locked_target_board_id: '',
    contribution_board_id: '',
    default_type: 'place',
    count: 12,
    vibe: 'curator',
    narration_style: 'storyteller',
    prompt: 'A carefully researched board',
    pasted_list: '',
    source_url: '',
    off_grid_name: '',
    off_grid_address: '',
    off_grid_tip: '',
    stack_cta_label: '',
    stack_cta_url: '',
    tour_voice_style: 'historian',
    tour_pace_or_style: 'Standard',
    tour_extras: [],
    result: {
      board: { title: 'Draft' },
      cards: [{ id: 'card-1', title: 'First card' }],
      wizard_preferences: { media_mode: 'images' },
    },
    selected_card_ids: ['card-1'],
    created_at_iso: '2026-08-16T00:00:00.000Z',
    updated_at_iso: '2026-08-16T00:00:00.000Z',
    server_updated_at: serverTimestamp(),
    ...overrides,
  };
}

function videoLibraryRecord(overrides = {}) {
  return {
    id: 'board_wizard-board-1',
    owner_user_id: ownerUid,
    source_type: 'board',
    video_kind: 'full',
    source_id: 'wizard-board-1',
    source_title: 'My saved board',
    source_route: '/boards/wizard-board-1',
    source_updated_at_iso: '2026-08-23T00:00:00.000Z',
    poster_url: '',
    video_url: 'https://example.com/phone.mp4',
    storage_path: 'users/board-owner/video-library/boards/wizard-board-1/full/vertical/render.mp4',
    public_storage_path: '',
    public_share_url: '',
    mime_type: 'video/mp4',
    ratio: 'vertical',
    duration_seconds: 24,
    render_version: 'stack-video-v14',
    narration_enabled: true,
    generated_at_iso: '2026-08-23T00:00:00.000Z',
    updated_at_iso: '2026-08-23T00:00:00.000Z',
    server_updated_at: serverTimestamp(),
    ...overrides,
  };
}

before(async () => {
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnvironment.clearFirestore();
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'users', ownerUid), { role: 'member' });
    await setDoc(doc(database, 'users', ownerUid, 'board_wizard_drafts', 'wizard-board-1'), {
      id: 'wizard-board-1',
      owner_user_id: ownerUid,
    });
  });
});

after(async () => {
  await testEnvironment?.cleanup();
});

test('owner can atomically save a personal wizard board and remove its draft', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const boardReference = doc(database, 'boards', 'wizard-board-1');
  const draftReference = doc(database, 'users', ownerUid, 'board_wizard_drafts', 'wizard-board-1');
  const batch = writeBatch(database);
  batch.set(boardReference, personalWizardBoard());
  batch.delete(draftReference);

  await assertSucceeds(batch.commit());

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    assert.equal((await getDoc(doc(context.firestore(), 'boards', 'wizard-board-1'))).exists(), true);
    assert.equal((await getDoc(doc(context.firestore(), 'users', ownerUid, 'board_wizard_drafts', 'wizard-board-1'))).exists(), false);
  });
});

test('a complete authored tour survives draft save, reload, and atomic board publication', async () => {
  const { parseTourItinerary } = await import('../../functions/lib/board-wizard-tour-source.js');
  const { buildTourItineraryBatch } = await import('../../functions/lib/board-wizard-tour-itinerary.js');
  const { script } = JSON.parse(await readFile(new URL('../fixtures/london-eagles-tour.json', import.meta.url), 'utf8'));
  const source = parseTourItinerary(script);
  const generated = buildTourItineraryBatch(source, 'walking-tour', {
    voiceStyle: 'historian', paceOrRouteStyle: 'Standard', extras: [],
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const draftRef = doc(database, 'users', ownerUid, 'board_wizard_drafts', 'london-tour-draft');
  const cards = JSON.parse(JSON.stringify(generated.cards.map((card, i) => ({ ...card, id: `stop-${i + 1}` }))));
  await assertSucceeds(setDoc(draftRef, personalWizardDraft({
    id: 'london-tour-draft', mode: 'walking-tour', prompt: script, count: 9,
    result: { board: generated.board, cards }, selected_card_ids: cards.map(card => card.id),
  })));
  const restored = (await getDoc(draftRef)).data();
  assert.equal(restored.prompt, script);
  assert.equal(restored.result.cards[8].tour.guideScript, source.items[8].guideScript);
  const boardRef = doc(database, 'boards', 'london-tour');
  const batch = writeBatch(database);
  batch.set(boardRef, personalWizardBoard({ ...restored.result.board, id: 'london-tour', cards: restored.result.cards }));
  batch.delete(draftRef);
  await assertSucceeds(batch.commit());
  assert.deepEqual((await getDoc(boardRef)).data().cards, cards);
  assert.equal((await getDoc(draftRef)).exists(), false);
});

test('personal board description boundary matches the client persistence contract', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(setDoc(
    doc(database, 'boards', 'description-at-limit'),
    personalWizardBoard({ id: 'description-at-limit', description: 'x'.repeat(5000) }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'description-over-limit'),
    personalWizardBoard({ id: 'description-over-limit', description: 'x'.repeat(5001) }),
  ));
});

test('owner can save a verified URL listing gallery with more than twelve remote photos', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const imageUrls = Array.from(
    { length: 41 },
    (_, index) => `https://photos.zillowstatic.com/fp/${index.toString(16).padStart(32, '0')}-cc_ft_1536.webp`,
  );
  await assertSucceeds(setDoc(
    doc(database, 'boards', 'full-listing-gallery'),
    personalWizardBoard({
      id: 'full-listing-gallery',
      cards: [{
        id: 'listing-overview',
        title: 'Property overview',
        notes: '',
        imageUrl: imageUrls[0],
        imageUrls,
        imageSource: 'source-page',
        sourceUrl: 'https://www.zillow.com/homedetails/example/141490995_zpid/',
        tags: ['listing', 'real-estate', 'source-image'],
      }],
    }),
  ));
});

test('owner can stage a photo board privately in Studio and publish it later', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const boardReference = doc(database, 'boards', 'wizard-board-1');
  const draftReference = doc(database, 'users', ownerUid, 'board_wizard_drafts', 'wizard-board-1');
  const privatePhotoDraft = personalWizardBoard({
    visibility: 'private',
    photoStoryBoard: true,
    photoStudioDraft: true,
    cards: [{ id: 'photo-1', title: 'Photo 1', notes: '', imageUrl: 'https://example.com/photo.jpg' }],
  });
  const batch = writeBatch(database);
  batch.set(boardReference, privatePhotoDraft);
  batch.delete(draftReference);

  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(boardReference));
  await assertFails(getDoc(doc(
    testEnvironment.authenticatedContext('different-user').firestore(),
    'boards',
    'wizard-board-1',
  )));

  await assertSucceeds(setDoc(boardReference, {
    ...privatePhotoDraft,
    cards: [{ id: 'photo-1', title: 'Opening day', notes: 'A finished narration.', imageUrl: 'https://example.com/photo.jpg' }],
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));

  await assertSucceeds(setDoc(boardReference, {
    ...privatePhotoDraft,
    visibility: 'public',
    photoStudioDraft: false,
    updated_at_iso: '2026-08-12T02:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(doc(
    testEnvironment.unauthenticatedContext().firestore(),
    'boards',
    'wizard-board-1',
  )));
});

test('publishing a historical photo draft clears its draft flag in the same small update', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', 'historical-photo-draft'), {
      owner_user_id: ownerUid, title: 'Photo story', visibility: 'private',
      photoStoryBoard: true, photoStudioDraft: true,
      cards: [{ title: 'Historical card with no current schema' }],
    });
  });
  const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', 'historical-photo-draft');
  const publication = { visibility: 'public', photoStudioDraft: false,
    updated_at_iso: '2026-09-11T12:00:00.000Z', server_updated_at: serverTimestamp() };
  await assertFails(updateDoc(doc(testEnvironment.authenticatedContext('outsider').firestore(), 'boards', 'historical-photo-draft'), publication));
  await assertSucceeds(updateDoc(reference, publication));
  const published = await assertSucceeds(getDoc(doc(testEnvironment.unauthenticatedContext().firestore(), 'boards', 'historical-photo-draft')));
  assert.equal(published.data().visibility, 'public');
  assert.equal(published.data().photoStudioDraft, false);
  assert.deepEqual(published.data().cards, [{ title: 'Historical card with no current schema' }]);
  await assertFails(updateDoc(reference, { ...publication, visibility: 'private', photoStudioDraft: true }));
});

test('photo Studio exception cannot be used for an ordinary private board', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertFails(setDoc(
    doc(database, 'boards', 'photo-draft-missing-story-flag'),
    personalWizardBoard({
      id: 'photo-draft-missing-story-flag',
      visibility: 'private',
      photoStudioDraft: true,
    }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'photo-draft-wrong-kind'),
    personalWizardBoard({
      id: 'photo-draft-wrong-kind',
      visibility: 'private',
      kind: 'walking-tour',
      photoStoryBoard: true,
      photoStudioDraft: true,
    }),
  ));
});

test('board narration length accepts supported timing and rejects out-of-range values', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  for (const seconds of [5, 30, 180]) {
    await assertSucceeds(setDoc(
      doc(database, 'boards', `narration-${seconds}`),
      personalWizardBoard({ id: `narration-${seconds}`, narrationSecondsPerCard: seconds }),
    ));
  }

  for (const seconds of [4, 181]) {
    await assertFails(setDoc(
      doc(database, 'boards', `narration-invalid-${seconds}`),
      personalWizardBoard({ id: `narration-invalid-${seconds}`, narrationSecondsPerCard: seconds }),
    ));
  }
});

test('owner can revise a 30-second script after video publication without replacing video metadata', async () => {
  const boardId = 'published-script-board';
  const boardReference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', boardId);
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', boardId), personalWizardBoard({
      id: boardId,
      narrationSecondsPerCard: 30,
      socialVideoUrl: 'https://example.com/full.mp4',
      socialVideoMimeType: 'video/mp4',
      socialVideoRenderVersion: 'stack-video-v14',
      trailerVideoUrl: 'https://example.com/trailer.mp4',
      trailerVideoMimeType: 'video/mp4',
      trailerVideoRenderVersion: 'stack-trailer-v1',
      trailerVideoScript: 'A published trailer script.',
      trailerVideoSourceFingerprint: 'original-fingerprint',
      legacy_board_field: 'preserve me',
      cards: [{ id: 'case-1', title: 'The case', notes: 'Original narration.' }],
      server_updated_at: new Date('2026-09-23T00:00:00.000Z'),
    }));
  });

  const narration = 'A revised account of the case. '.repeat(30).trim();
  const scriptPatch = {
    cards: [{ id: 'case-1', title: 'The case', notes: narration }],
    socialVideoRenderVersion: '',
    socialLandscapeVideoRenderVersion: '',
    trailerVideoRenderVersion: '',
    trailerLandscapeVideoRenderVersion: '',
    trailerVideoSourceFingerprint: '',
    updated_at_iso: '2026-09-23T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  };
  await assertSucceeds(updateDoc(boardReference, scriptPatch));
  const saved = (await assertSucceeds(getDoc(boardReference))).data();
  assert.equal(saved.cards[0].notes, narration);
  assert.equal(saved.narrationSecondsPerCard, 30);
  assert.equal(saved.socialVideoUrl, 'https://example.com/full.mp4');
  assert.equal(saved.trailerVideoUrl, 'https://example.com/trailer.mp4');
  assert.equal(saved.legacy_board_field, 'preserve me');

  await assertFails(updateDoc(boardReference, { ...scriptPatch, socialVideoUrl: 'https://example.com/replaced.mp4' }));
  await assertFails(updateDoc(
    doc(testEnvironment.authenticatedContext('another-user').firestore(), 'boards', boardId),
    scriptPatch,
  ));
});

test('owner can save narration on a richly populated 30-card board', async () => {
  // Sanitized shape of a real board that previously exhausted Firestore's
  // 1,000-expression limit. No source narration or account data is retained.
  const board = JSON.parse(await readFile(new URL('./fixtures/rich-board-shape.json', import.meta.url), 'utf8'));
  const boardId = board.id;
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', boardId), {
      ...board, narrationSecondsPerCard: 30,
      server_updated_at: new Date('2026-09-01T00:00:00.000Z'),
    });
  });
  const editedCards = board.cards.map((card, index) => index === 0
    ? { ...card, notes: 'Revised narration for card 1.' }
    : card);
  const scriptPatch = {
    ...boardStudioPatch({ ...board, cards: editedCards,
      socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '',
      trailerVideoRenderVersion: '', trailerLandscapeVideoRenderVersion: '',
      trailerVideoSourceFingerprint: '',
      updated_at_iso: '2026-09-23T09:00:00.000Z',
    }, 'script'),
    server_updated_at: serverTimestamp(),
  };
  await assertFails(updateDoc(doc(testEnvironment.authenticatedContext('another-user').firestore(), 'boards', boardId), scriptPatch));
  const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', boardId);
  await assertFails(updateDoc(reference, { ...scriptPatch, socialVideoUrl: 'https://example.com/forged.mp4' }));
  await assertFails(updateDoc(reference, { ...scriptPatch, owner_user_id: 'another-user' }));
  await assertSucceeds(updateDoc(reference, scriptPatch));
  const studioKinds = ['cover', 'fresh-narration', 'cards', 'settings', 'final-screen'];
  for (const [index, kind] of studioKinds.entries()) {
    await assertSucceeds(updateDoc(reference, {
      ...boardStudioPatch({ ...board, cards: editedCards,
        socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '',
        trailerVideoRenderVersion: '', trailerLandscapeVideoRenderVersion: '',
        trailerVideoSourceFingerprint: '',
        updated_at_iso: `2026-09-23T10:0${index}:00.000Z`,
      }, kind),
      server_updated_at: serverTimestamp(),
    }));
  }
  await assertSucceeds(updateDoc(reference, {
    ...boardVoicePreferencePatch('calm-documentary', '2026-09-23T10:00:00.000Z'),
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(reference, {
    ...boardAudioPreferencePatch('none', 0.2, '2026-09-23T11:00:00.000Z'),
    server_updated_at: serverTimestamp(),
  }));
  const saved = (await getDoc(reference)).data();
  assert.equal(saved.cards.length, 30);
  assert.equal(saved.cards[0].notes, 'Revised narration for card 1.');
  assert.equal(saved.narrationSecondsPerCard, 30);
});

test('general editor can replace a cover after script saves without rewriting the rich board', async () => {
  const rich = JSON.parse(await readFile(new URL('./fixtures/rich-board-shape.json', import.meta.url), 'utf8'));
  const stored = { ...rich, custom_slug: 'william-penn',
    trailerVideoScriptUpdatedAt: '2026-09-26T10:00:00.000Z',
    server_updated_at: new Date('2026-09-26T10:00:00.000Z') };
  await testEnvironment.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'boards', stored.id), stored);
  });
  const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
  const cards = stored.cards.map((card, index) => index === 0 ? { ...card, notes: 'Latest saved script.' } : card);
  await assertSucceeds(updateDoc(reference, { ...boardStudioPatch({ ...stored, cards,
    socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '',
    trailerVideoRenderVersion: '', trailerLandscapeVideoRenderVersion: '', trailerVideoSourceFingerprint: '',
    updated_at_iso: '2026-09-26T11:00:00.000Z' }, 'script'), server_updated_at: serverTimestamp() }));
  const before = (await getDoc(reference)).data();
  const next = { ...before, imageUrl: 'https://example.com/replacement-cover.jpg', updated_at_iso: '2026-09-26T12:00:00.000Z' };
  // The old editor rebuilt the document from the client model, dropping
  // server-only fields and the nonce left by the successful script save.
  const { trailerVideoScriptUpdatedAt, studioSaveNonce, custom_slug, ...oldFullSave } = next;
  await assertFails(setDoc(reference, { ...oldFullSave, server_updated_at: serverTimestamp() }));
  const patch = { ...boardDetailsPatch(before, next), server_updated_at: serverTimestamp() };
  await assertSucceeds(updateDoc(reference, patch));
  const saved = (await getDoc(reference)).data();
  assert.equal(saved.imageUrl, next.imageUrl);
  for (const key of Object.keys(before).filter(key => !(key in patch))) assert.deepEqual(saved[key], before[key], key);
  assert.deepEqual(saved.cards, cards);
  // Repeat and remove the cover, including after an unrelated concurrent script update.
  await updateDoc(reference, { ...boardStudioPatch({ ...saved, cards: [...cards].reverse() }, 'cards'), server_updated_at: serverTimestamp() });
  await assertSucceeds(updateDoc(reference, { ...boardDetailsPatch(next, { ...next, imageUrl: '' }), server_updated_at: serverTimestamp() }));
  assert.equal((await getDoc(reference)).data().imageUrl, '');
  assert.deepEqual((await getDoc(reference)).data().cards, [...cards].reverse());
});

for (const visibility of ['public', 'unlisted', 'private']) {
  test(`general editor preserves legacy content and validates changes on a ${visibility} board`, async () => {
    const stored = personalWizardBoard({ visibility, description: 'Legacy description. '.repeat(40),
      backNote: 'Legacy notes. '.repeat(40), legacy_field: true, socialVideoUrl: 'https://example.com/saved.mp4' });
    await testEnvironment.withSecurityRulesDisabled(async c => {
      await setDoc(doc(c.firestore(), 'users', ownerUid), { role: 'member', pricingPlan: 'creator', subscriptionStatus: 'active' });
      await setDoc(doc(c.firestore(), 'boards', stored.id), stored);
    });
    const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
    const next = { ...stored, imageUrl: 'https://example.com/new.jpg' };
    const patch = () => ({ ...boardDetailsPatch(stored, next), server_updated_at: serverTimestamp() });
    for (const context of [testEnvironment.unauthenticatedContext(), testEnvironment.authenticatedContext('outsider')]) {
      await assertFails(updateDoc(doc(context.firestore(), 'boards', stored.id), patch()));
    }
    for (const invalid of [
      { owner_user_id: 'outsider' }, { cards: [{ id: 'unauthorized-card-edit' }] }, { custom_slug: 'forged' },
      { atlas_id: 'forged' }, { team_id: 'forged' }, { imageUrl: 123 }, { imageUrl: 'x'.repeat(2501) },
      { title: '' }, { title: 'x'.repeat(241) }, { description: 'x'.repeat(5001) }, { backNote: 'x'.repeat(301) },
      { icon: 'x'.repeat(65) }, { tone: 'invalid' }, { logoUrl: 'x'.repeat(2001) },
      { logoLinkUrl: 'x'.repeat(241) }, { stackCtaLabel: 'x'.repeat(49) }, { stackCtaUrl: 'x'.repeat(241) },
      { stickers: Array(49).fill('star') }, { photoStudioDraft: true }, { visibility: 'invalid' },
      { socialVideoRenderVersion: 'forged' }, { server_updated_at: new Date(0) },
    ]) await assertFails(updateDoc(reference, { ...patch(), ...invalid }));
    await assertSucceeds(updateDoc(reference, patch()));
    const saved = (await getDoc(reference)).data();
    assert.equal(saved.description, stored.description);
    assert.equal(saved.backNote, stored.backNote);
    assert.equal(saved.visibility, visibility);
    assert.equal(saved.socialVideoUrl, stored.socialVideoUrl);
    const edits = { title: 'New title', description: 'New description', backNote: 'New note', icon: 'school',
      tone: 'blue', logoUrl: 'https://example.com/logo.png', logoLinkUrl: 'https://example.com',
      stackCtaLabel: 'Explore', stackCtaUrl: 'https://example.com/explore', stickers: [] };
    await assertSucceeds(updateDoc(reference, { ...boardDetailsPatch(saved, { ...saved, ...edits }), server_updated_at: serverTimestamp() }));
    for (const [key, value] of Object.entries(edits)) assert.deepEqual((await getDoc(reference)).data()[key], value);
  });
}

test('general editor enforces private-plan access and rejects direct edits of team snapshots', async () => {
  const stored = personalWizardBoard();
  await testEnvironment.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'boards', stored.id), stored);
    await setDoc(doc(c.firestore(), 'boards', 'team-snapshot'), { ...stored, id: 'team-snapshot', team_id: 'team-1' });
  });
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const next = { ...stored, imageUrl: 'https://example.com/new.jpg', visibility: 'private' };
  await assertFails(updateDoc(doc(owner, 'boards', stored.id), { ...boardDetailsPatch(stored, next), server_updated_at: serverTimestamp() }));
  await assertFails(updateDoc(doc(owner, 'boards', 'team-snapshot'), { ...boardDetailsPatch(stored, { ...next, visibility: 'public' }), server_updated_at: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(owner, 'boards', stored.id), { ...boardDetailsPatch(stored, { ...next, visibility: 'unlisted' }), server_updated_at: serverTimestamp() }));
  assert.equal((await getDoc(doc(owner, 'boards', stored.id))).data().visibility, 'unlisted');
});

test('all small Studio saves work on a published board and preserve unrelated fields', async () => {
  const boardId = 'published-studio-edits';
  const ownerDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  const reference = doc(ownerDatabase, 'boards', boardId);
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', boardId), personalWizardBoard({
      id: boardId,
      socialVideoUrl: 'https://example.com/full.mp4',
      socialVideoMimeType: 'video/mp4',
      socialVideoRenderVersion: 'stack-video-v14',
      trailerVideoUrl: 'https://example.com/trailer.mp4',
      trailerVideoMimeType: 'video/mp4',
      trailerVideoRenderVersion: 'stack-trailer-v1',
      trailerVideoScript: 'A published trailer script.',
      legacy_board_field: 'preserve me',
      cards: [{ id: 'case-1', title: 'The case', notes: 'Original narration.' }],
      server_updated_at: new Date('2026-09-23T00:00:00.000Z'),
    }));
  });

  const clearedVersions = {
    socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '',
    trailerVideoRenderVersion: '', trailerLandscapeVideoRenderVersion: '',
    trailerVideoSourceFingerprint: '',
  };
  const saveStep = async (name, patch) => {
    try {
      await assertSucceeds(updateDoc(reference, { ...patch, server_updated_at: serverTimestamp() }));
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const coverRecord = { ...(await getDoc(reference)).data(), ...clearedVersions,
    title: 'Updated case board', description: 'Updated description', imageUrl: 'https://example.com/new-cover.jpg',
    updated_at_iso: '2026-09-23T01:00:00.000Z' };
  await saveStep('cover', boardStudioPatch(coverRecord, 'cover'));

  const freshRecord = { ...coverRecord, cards: [{ id: 'case-1', title: 'The case', notes: 'Original narration.', videoNarrationRevision: 1 }],
    updated_at_iso: '2026-09-23T02:00:00.000Z' };
  await saveStep('fresh narration', boardStudioPatch(freshRecord, 'fresh-narration'));

  const cardRecord = { ...freshRecord, cards: [
    { id: 'case-1', title: 'The case', notes: 'Original narration.', videoNarrationRevision: 1 },
    { id: 'case-2', title: 'Another case', notes: 'A new card.' },
  ], updated_at_iso: '2026-09-23T02:30:00.000Z' };
  await saveStep('card edit', boardStudioPatch(cardRecord, 'cards'));

  const settingsRecord = { ...cardRecord, title: 'Cases with captions',
    showCardNumbers: false, insideCardsDisplay: 'alongside', askVisitorLanguage: true, visibility: 'public',
    photoStudioDraft: false, updated_at_iso: '2026-09-23T02:45:00.000Z' };
  await saveStep('board settings', boardStudioPatch(settingsRecord, 'settings'));

  const finalRecord = { ...settingsRecord, socialVideoClosingHeadline: 'Read the full board',
    socialVideoClosingMessage: 'Continue exploring these cases.', socialVideoClosingShowQrCode: true,
    socialVideoClosingImage: 'cover', socialVideoClosingCustomImageUrl: '', socialVideoClosingDurationSeconds: 3,
    updated_at_iso: '2026-09-23T03:00:00.000Z' };
  await saveStep('final screen', boardStudioPatch(finalRecord, 'final-screen'));

  await saveStep('music preference', boardAudioPreferencePatch('none', 0.2, '2026-09-23T04:00:00.000Z'));
  await saveStep('voice preference', boardVoicePreferencePatch('calm-documentary', '2026-09-23T05:00:00.000Z'));
  const libraryVoiceId = `shared-${libraryVoiceCatalog[0].providerVoiceId}`;
  await saveStep('library voice preference', boardVoicePreferencePatch(libraryVoiceId, '2026-09-23T05:01:00.000Z'));
  await assertFails(updateDoc(reference, {
    ...boardVoicePreferencePatch('shared-NotAnApprovedVoiceId', '2026-09-23T05:02:00.000Z'),
    server_updated_at: serverTimestamp(),
  }));

  const saved = (await assertSucceeds(getDoc(reference))).data();
  assert.equal(saved.title, 'Cases with captions');
  assert.equal(saved.cards[0].videoNarrationRevision, 1);
  assert.equal(saved.cards[1].title, 'Another case');
  assert.equal(saved.showCardNumbers, false);
  assert.equal(saved.askVisitorLanguage, true);
  await assertFails(updateDoc(reference, { ...boardStudioPatch({ ...settingsRecord, askVisitorLanguage: 'yes' }, 'settings'), server_updated_at: serverTimestamp() }));
  assert.equal(saved.insideCardsDisplay, 'alongside');
  assert.equal(saved.socialVideoClosingHeadline, 'Read the full board');
  assert.equal(saved.socialVideoAudioTrackId, 'none');
  assert.equal(saved.stackNarratorVoiceId, libraryVoiceId);
  assert.equal(saved.socialVideoUrl, 'https://example.com/full.mp4');
  assert.equal(saved.trailerVideoUrl, 'https://example.com/trailer.mp4');
  assert.equal(saved.legacy_board_field, 'preserve me');

  await assertFails(updateDoc(reference, {
    ...boardAudioPreferencePatch('none', 0.2, '2026-09-23T06:00:00.000Z'),
    socialVideoUrl: 'https://example.com/overwritten.mp4', server_updated_at: serverTimestamp(),
  }));
  await assertFails(updateDoc(reference, {
    ...boardStudioPatch({ ...settingsRecord, visibility: 'private',
      updated_at_iso: '2026-09-23T07:00:00.000Z' }, 'settings'),
    server_updated_at: serverTimestamp(),
  }));
});

test('changing only the visitor language prompt preserves published video revisions', async () => {
  const stored = personalWizardBoard({ showCardNumbers: true, insideCardsDisplay: 'nested', photoStudioDraft: false,
    socialVideoRenderVersion: 'published-v1', socialLandscapeVideoRenderVersion: 'published-v1',
    trailerVideoRenderVersion: 'trailer-v1', trailerLandscapeVideoRenderVersion: 'trailer-v1',
    trailerVideoSourceFingerprint: 'published-source' });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', stored.id), stored);
  });
  const ref = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
  await assertSucceeds(updateDoc(ref, { ...boardStudioPatch({ ...stored, askVisitorLanguage: true }, 'settings'), server_updated_at: serverTimestamp() }));
  const saved = (await getDoc(ref)).data();
  assert.equal(saved.askVisitorLanguage, true);
  assert.equal(saved.socialVideoRenderVersion, 'published-v1');
  assert.equal(saved.trailerVideoSourceFingerprint, 'published-source');
  await assertSucceeds(updateDoc(ref, { ...boardStudioPatch({ ...saved, askVisitorLanguage: false, visibility: 'unlisted', photoStudioDraft: false }, 'settings'), server_updated_at: serverTimestamp() }));
  const unlisted = (await getDoc(ref)).data();
  assert.equal(unlisted.visibility, 'unlisted');
  assert.equal(unlisted.askVisitorLanguage, false);
  assert.equal(unlisted.socialVideoRenderVersion, 'published-v1');
});

test('board-inside title and visibility updates preserve legacy fields and videos', async () => {
  const boardId = 'published-board-inside';
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', boardId), personalWizardBoard({
      id: boardId, parentBoardId: 'parent-board', parentBoardTitle: 'Old parent title',
      socialVideoUrl: 'https://example.com/child-video.mp4', legacy_board_field: 'preserve me',
    }));
  });
  const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', boardId);
  await assertSucceeds(updateDoc(reference, {
    visibility: 'unlisted', parentBoardTitle: 'New parent title', photoStudioDraft: false,
    updated_at_iso: '2026-09-23T08:00:00.000Z', server_updated_at: serverTimestamp(),
  }));
  const saved = (await getDoc(reference)).data();
  assert.equal(saved.parentBoardTitle, 'New parent title');
  assert.equal(saved.visibility, 'unlisted');
  assert.equal(saved.socialVideoUrl, 'https://example.com/child-video.mp4');
  assert.equal(saved.legacy_board_field, 'preserve me');
});

test('board narrator accepts stable personal voice references and rejects malformed references', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'personal-voice-board'),
      personalWizardBoard({ id: 'personal-voice-board' }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const boardReference = doc(database, 'boards', 'personal-voice-board');

  await assertSucceeds(updateDoc(boardReference, {
    stackNarratorVoiceId: 'personal-voice:Abc_123-voice',
    updated_at_iso: '2026-08-30T00:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(boardReference, {
    stackNarratorVoiceId: 'ms-walker-southern',
    updated_at_iso: '2026-08-30T00:00:30.000Z',
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(boardReference, personalWizardBoard({
    id: 'personal-voice-board',
    stackNarratorVoiceId: 'ms-walker-southern',
    updated_at_iso: '2026-08-30T00:00:40.000Z',
  })));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'boards', 'personal-voice-board'), {
      socialVideoUrl: 'https://example.com/existing-voice-video.mp4',
      socialVideoRenderVersion: 'old-voice-render',
    });
  });
  await assertSucceeds(updateDoc(boardReference, {
    ...boardVoicePreferencePatch('calm-documentary', '2026-08-30T00:00:50.000Z'),
    server_updated_at: serverTimestamp(),
  }));
  const voiceSaved = (await getDoc(boardReference)).data();
  assert.equal(voiceSaved.socialVideoRenderVersion, '');
  assert.equal(voiceSaved.socialVideoUrl, 'https://example.com/existing-voice-video.mp4');
  await assertFails(updateDoc(boardReference, {
    stackNarratorVoiceId: 'personal-voice:invalid/voice',
    updated_at_iso: '2026-08-30T00:01:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
});

test('owner can save each media preference without adding a top-level draft field', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  for (const mediaMode of ['images', 'mixed', 'videos']) {
    const draftId = `media-draft-${mediaMode}`;
    const payload = personalWizardDraft({
      id: draftId,
      result: {
        board: { title: 'Draft' },
        cards: [{ id: 'card-1', title: 'First card' }],
        wizard_preferences: { media_mode: mediaMode },
      },
    });
    assert.equal('media_mode' in payload, false);
    await assertSucceeds(setDoc(
      doc(database, 'users', ownerUid, 'board_wizard_drafts', draftId),
      payload,
    ));
  }
});

test('nearby gems drafts and boards save without persisting an origin', async () => {
  const generationGrantId = 'nearby-generation-grant-123456';
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'nearby_gem_generation_grants', generationGrantId), {
      owner_user_id: ownerUid,
      board_id: 'nearby-gems-draft',
      expires_at: new Date('2099-01-01T00:00:00.000Z'),
    });
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const draftId = 'nearby-gems-draft';
  const draft = personalWizardDraft({
    id: draftId,
    mode: 'nearby-gems',
    count: 8,
    vibe: 'traveler',
    prompt: '',
  });
  assert.equal('latitude' in draft, false);
  assert.equal('longitude' in draft, false);
  assert.equal('manual_location' in draft, false);
  await assertSucceeds(setDoc(
    doc(database, 'users', ownerUid, 'board_wizard_drafts', draftId),
    draft,
  ));

  const board = personalWizardBoard({
    id: draftId,
    visibility: 'private',
    kind: 'nearby-gems',
    title: 'Gems near Cape May, New Jersey',
    nearbyGems: {
      locationLabel: 'Cape May, New Jersey',
      range: 'quick-drive',
      travelMode: 'driving',
      defaultSort: 'travel-time',
      generatedAt: '2026-08-22T00:00:00.000Z',
      originStored: false,
      generationGrantId,
    },
  });
  const batch = writeBatch(database);
  batch.set(doc(database, 'boards', draftId), board);
  batch.delete(doc(database, 'users', ownerUid, 'board_wizard_drafts', draftId));
  await assertSucceeds(batch.commit());

  await assertSucceeds(getDoc(doc(database, 'boards', draftId)));
  await assertFails(getDoc(doc(
    testEnvironment.authenticatedContext('different-user').firestore(),
    'boards',
    draftId,
  )));
  await assertFails(getDoc(doc(testEnvironment.unauthenticatedContext().firestore(), 'boards', draftId)));

  await assertSucceeds(setDoc(doc(database, 'boards', draftId), {
    ...board,
    visibility: 'public',
    updated_at_iso: '2026-08-22T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(doc(testEnvironment.unauthenticatedContext().firestore(), 'boards', draftId)));

  await assertSucceeds(setDoc(doc(database, 'boards', draftId), {
    ...board,
    visibility: 'private',
    updated_at_iso: '2026-08-22T02:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
});

test('nearby privacy exception rejects missing or mismatched server grants', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const metadata = {
    locationLabel: 'Cape May, New Jersey',
    range: 'walk',
    travelMode: 'walking',
    defaultSort: 'travel-time',
    generatedAt: '2026-08-22T00:00:00.000Z',
    originStored: false,
    generationGrantId: 'missing-generation-grant-123456',
  };
  await assertFails(setDoc(
    doc(database, 'boards', 'fake-nearby-board'),
    personalWizardBoard({
      id: 'fake-nearby-board',
      kind: 'nearby-gems',
      visibility: 'private',
      nearbyGems: metadata,
    }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'ordinary-private-board'),
    personalWizardBoard({ id: 'ordinary-private-board', visibility: 'private' }),
  ));
});

test('wizard draft media mode cannot bypass its allowlist or ownership', async () => {
  const ownerDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(
    doc(ownerDatabase, 'users', ownerUid, 'board_wizard_drafts', 'media-draft-invalid'),
    personalWizardDraft({ id: 'media-draft-invalid', media_mode: 'random' }),
  ));

  const otherDatabase = testEnvironment.authenticatedContext('different-user').firestore();
  await assertFails(setDoc(
    doc(otherDatabase, 'users', ownerUid, 'board_wizard_drafts', 'media-draft-other'),
    personalWizardDraft({ id: 'media-draft-other' }),
  ));
});

test('legacy wizard drafts remain writable without media preferences', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const legacyDraft = personalWizardDraft({
    id: 'media-draft-legacy',
    result: { board: { title: 'Legacy draft' }, cards: [{ id: 'card-1' }] },
  });

  await assertSucceeds(setDoc(
    doc(database, 'users', ownerUid, 'board_wizard_drafts', 'media-draft-legacy'),
    legacyDraft,
  ));
});

test('video library accepts a complete landscape variant and remains compatible with older records', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const collectionPath = ['users', ownerUid, 'videos'];
  await assertSucceeds(setDoc(
    doc(database, ...collectionPath, 'board_wizard-board-1'),
    videoLibraryRecord(),
  ));
  await assertSucceeds(setDoc(
    doc(database, ...collectionPath, 'board_wizard-board-2'),
    videoLibraryRecord({
      id: 'board_wizard-board-2',
      source_id: 'wizard-board-2',
      landscape_video_url: 'https://example.com/landscape.mp4',
      landscape_storage_path: 'users/board-owner/video-library/boards/wizard-board-2/full/landscape/render.mp4',
      landscape_public_storage_path: '',
      landscape_mime_type: 'video/mp4',
      landscape_duration_seconds: 24,
      landscape_render_version: 'stack-video-v14',
      landscape_generated_at_iso: '2026-08-23T00:00:00.000Z',
    }),
  ));
  await assertFails(setDoc(
    doc(database, ...collectionPath, 'board_wizard-board-3'),
    videoLibraryRecord({
      id: 'board_wizard-board-3',
      source_id: 'wizard-board-3',
      landscape_video_url: 'https://example.com/incomplete.mp4',
    }),
  ));
});

test('analytics collections cannot be read or written directly by any client', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'board_analytics_daily_shards', 'wizard-board-1__2026-08-19__0'), {
      board_id: 'wizard-board-1',
      day: '2026-08-19',
      counts: { views: 4 },
    });
    await setDoc(doc(context.firestore(), 'users', 'admin-user'), { role: 'admin' });
  });

  for (const database of [
    testEnvironment.unauthenticatedContext().firestore(),
    testEnvironment.authenticatedContext(ownerUid).firestore(),
    testEnvironment.authenticatedContext('admin-user').firestore(),
  ]) {
    const reference = doc(database, 'board_analytics_daily_shards', 'wizard-board-1__2026-08-19__0');
    await assertFails(getDoc(reference));
    await assertFails(setDoc(reference, { counts: { views: 999 } }));
  }
});

test('public board summaries are public-read and server-write only', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'public_board_summaries', 'public-board'), {
      id: 'public-board',
      visibility: 'public',
      owner_public_slug: 'board-owner',
      is_root: true,
      created_at_iso: '2026-08-21T00:00:00.000Z',
    });
    await setDoc(doc(database, 'public_board_summaries', 'private-board'), {
      id: 'private-board',
      visibility: 'private',
      owner_public_slug: 'board-owner',
      is_root: true,
      created_at_iso: '2026-08-21T00:00:00.000Z',
    });
  });

  const anonymous = testEnvironment.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(anonymous, 'public_board_summaries', 'public-board')));
  await assertFails(getDoc(doc(anonymous, 'public_board_summaries', 'private-board')));
  const publicQuery = query(
    collection(anonymous, 'public_board_summaries'),
    where('visibility', '==', 'public'),
    limit(10),
  );
  const publicResults = await assertSucceeds(getDocs(publicQuery));
  assert.equal(publicResults.size, 1);

  for (const database of [
    testEnvironment.unauthenticatedContext().firestore(),
    testEnvironment.authenticatedContext(ownerUid).firestore(),
  ]) {
    await assertFails(setDoc(doc(database, 'public_board_summaries', 'client-write'), {
      id: 'client-write',
      visibility: 'public',
    }));
  }
});

test('older clients may save a personal board with null city metadata', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ atlas_id: null, generated_for_atlas_id: null }),
  ));
});

test('client payload may not claim privileged city publication metadata', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ atlas_id: 'atlas-philly' }),
  ));
});

test('owner can update a full personal board without hitting the rule expression limit', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({ server_updated_at: new Date('2026-08-12T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      title: 'My updated board',
      updated_at_iso: '2026-08-12T01:00:00.000Z',
    }),
  ));
});

test('visibility-only updates work for paid owners without rewriting the board', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'users', ownerUid), {
      role: 'member',
      pricingPlan: 'creator',
      subscriptionStatus: 'active',
    });
    await setDoc(
      doc(database, 'boards', 'legacy-visibility-board'),
      {
        ...personalWizardBoard({ id: 'legacy-visibility-board' }),
        legacy_field_that_is_no_longer_in_the_client_schema: true,
        server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
      },
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(updateDoc(doc(database, 'boards', 'legacy-visibility-board'), {
    visibility: 'private',
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDoc(doc(context.firestore(), 'boards', 'legacy-visibility-board'));
    assert.equal(snapshot.data()?.visibility, 'private');
    assert.equal(snapshot.data()?.legacy_field_that_is_no_longer_in_the_client_schema, true);
  });
});

test('visibility-only private updates still enforce ownership and plan access', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'protected-visibility-board'),
      personalWizardBoard({
        id: 'protected-visibility-board',
        server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
      }),
    );
  });
  const ownerDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  const otherDatabase = testEnvironment.authenticatedContext('different-user').firestore();
  const update = {
    visibility: 'private',
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  };

  await assertFails(updateDoc(doc(ownerDatabase, 'boards', 'protected-visibility-board'), update));
  await assertFails(updateDoc(doc(otherDatabase, 'boards', 'protected-visibility-board'), update));
});

test('platform admins can make their existing boards private with a visibility-only update', async () => {
  const adminUid = 'visibility-admin';
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'users', adminUid), { role: 'admin' });
    await setDoc(doc(database, 'boards', 'admin-visibility-board'), personalWizardBoard({
      id: 'admin-visibility-board',
      owner_user_id: adminUid,
      owner_public_slug: 'visibility-admin',
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
  });
  const database = testEnvironment.authenticatedContext(adminUid).firestore();

  await assertSucceeds(updateDoc(doc(database, 'boards', 'admin-visibility-board'), {
    visibility: 'private',
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
});

test('free owners can publish existing boards and can toggle Nearby Gems visibility', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'boards', 'free-private-board'), personalWizardBoard({
      id: 'free-private-board',
      visibility: 'private',
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
    await setDoc(doc(database, 'boards', 'free-nearby-board'), personalWizardBoard({
      id: 'free-nearby-board',
      kind: 'nearby-gems',
      visibility: 'public',
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(updateDoc(doc(database, 'boards', 'free-private-board'), {
    visibility: 'public',
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(database, 'boards', 'free-nearby-board'), {
    visibility: 'private',
    updated_at_iso: '2026-08-12T01:00:00.000Z',
    server_updated_at: serverTimestamp(),
  }));
});

test('owner can save a fresh narration revision with final-screen settings', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({ server_updated_at: new Date('2026-08-12T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      cards: [{
        id: 'card-1',
        title: 'Closing card',
        notes: 'A clean narration take.',
        stackNarration: 'A clean narration take.',
        contactDetails: {
          name: 'Jim Walker',
          organization: 'Mind Palace, Inc',
          phone: '4842559613',
          email: 'jim.walker@mindpalace.com',
        },
        videoNarrationRevision: 1,
      }],
      socialVideoRenderVersion: '',
      socialVideoClosingHeadline: 'Plan your own journey',
      socialVideoClosingMessage: 'Scan to explore every stop.',
      socialVideoClosingShowQrCode: false,
      socialVideoClosingImage: 'final-card',
      socialVideoClosingDurationSeconds: 4.5,
      updated_at_iso: '2026-08-12T01:00:00.000Z',
    }),
  ));
});

test('final-screen settings remain bounded by the board schema', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ socialVideoClosingDurationSeconds: 30 }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ socialVideoClosingImage: 'external-image' }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ socialVideoClosingImage: 'custom', socialVideoClosingCustomImageUrl: '' }),
  ));
});

test('owner can save a custom final-screen image', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      socialVideoClosingImage: 'custom',
      socialVideoClosingCustomImageUrl: 'https://storage.googleapis.com/example/final-screen.jpg',
    }),
  ));
});

test('video branding is limited to paid members and platform admins', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore();
    await setDoc(doc(database, 'boards', 'wizard-board-1'), personalWizardBoard({
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
    await setDoc(doc(database, 'users', 'platform-admin'), { role: 'admin' });
    await setDoc(doc(database, 'boards', 'admin-board'), personalWizardBoard({
      id: 'admin-board',
      owner_user_id: 'platform-admin',
      owner_public_slug: 'platform-admin',
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
  });
  const freeDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(setDoc(
    doc(freeDatabase, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'livingwiki',
      logo_url: '',
      updated_at_iso: '2026-08-12T01:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
  await assertFails(setDoc(
    doc(freeDatabase, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'none',
      logo_url: '',
      updated_at_iso: '2026-08-12T02:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
  await assertFails(setDoc(
    doc(freeDatabase, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'custom',
      logo_url: 'https://storage.googleapis.com/example/logo.png',
      updated_at_iso: '2026-08-12T02:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', ownerUid), {
      role: 'member',
      pricingPlan: 'creator',
      subscriptionStatus: 'active',
    });
  });
  const paidDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(setDoc(
    doc(paidDatabase, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'none',
      logo_url: '',
      updated_at_iso: '2026-08-12T03:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
  await assertSucceeds(setDoc(
    doc(paidDatabase, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'custom',
      logo_url: 'https://storage.googleapis.com/example/logo.png',
      updated_at_iso: '2026-08-12T04:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
  const adminDatabase = testEnvironment.authenticatedContext('platform-admin').firestore();
  await assertSucceeds(setDoc(
    doc(adminDatabase, 'boards', 'admin-board', 'video_settings', 'branding'),
    {
      owner_user_id: 'platform-admin',
      mode: 'none',
      logo_url: '',
      updated_at_iso: '2026-08-12T03:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
});

test('custom video branding requires a supported mode and non-empty logo URL', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'boards', 'wizard-board-1'), personalWizardBoard({
      server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
    }));
    await setDoc(doc(context.firestore(), 'users', ownerUid), {
      role: 'member',
      pricingPlan: 'creator',
      subscriptionStatus: 'active',
    });
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'custom',
      logo_url: '',
      updated_at_iso: '2026-08-12T01:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1', 'video_settings', 'branding'),
    {
      owner_user_id: ownerUid,
      mode: 'sponsored',
      logo_url: '',
      updated_at_iso: '2026-08-12T01:00:00.000Z',
      server_updated_at: serverTimestamp(),
    },
  ));
});

test('owner can update the Studio cover and final card together', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({ server_updated_at: new Date('2026-08-12T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      title: 'A stronger opening',
      description: '',
      imageUrl: 'https://storage.googleapis.com/example/cover.jpg',
      socialVideoClosingHeadline: 'Keep exploring',
      socialVideoClosingMessage: 'Scan to open the complete board.',
      socialVideoClosingShowQrCode: true,
      socialVideoClosingImage: 'cover',
      socialVideoClosingDurationSeconds: 4,
      updated_at_iso: '2026-08-12T02:00:00.000Z',
    }),
  ));
});

test('a non-owner cannot update an existing board through Studio fields', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({ server_updated_at: new Date('2026-08-12T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.authenticatedContext('different-user').firestore();

  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      title: 'Unauthorized cover edit',
      socialVideoClosingMessage: 'Unauthorized final-card edit',
      updated_at_iso: '2026-08-12T02:00:00.000Z',
    }),
  ));
});

test('owner can repair a legacy personal board that stored null city metadata', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({
        atlas_id: null,
        generated_for_atlas_id: null,
        server_updated_at: new Date('2026-08-12T00:00:00.000Z'),
      }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({
      title: 'Legacy board repaired',
      updated_at_iso: '2026-08-12T01:00:00.000Z',
    }),
  ));
});

test('signed-in users cannot save a board under another owner', async () => {
  const database = testEnvironment.authenticatedContext('different-user').firestore();

  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard(),
  ));
});

test('owner can create a public board collection', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertSucceeds(setDoc(
    doc(database, 'board_collections', 'collection-1'),
    publicBoardCollection(),
  ));
});

test('owner can check collection slug availability before creating it', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  const snapshot = await assertSucceeds(getDocs(query(
    collection(database, 'board_collections'),
    where('owner_user_id', '==', ownerUid),
    where('slug', '==', 'favorite-places'),
    limit(1),
  )));

  assert.equal(snapshot.empty, true);
});

test('public visitors can read a public board collection', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'board_collections', 'collection-1'),
      publicBoardCollection({ server_updated_at: new Date('2026-08-13T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.unauthenticatedContext().firestore();

  await assertSucceeds(getDoc(doc(database, 'board_collections', 'collection-1')));
});

test('another user cannot replace an owners board collection', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'board_collections', 'collection-1'),
      publicBoardCollection({ server_updated_at: new Date('2026-08-13T00:00:00.000Z') }),
    );
  });
  const database = testEnvironment.authenticatedContext('different-user').firestore();

  await assertFails(setDoc(
    doc(database, 'board_collections', 'collection-1'),
    publicBoardCollection({ owner_user_id: 'different-user' }),
  ));
});

test('public route documents are readable but never client-writable', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'public_board_routes', 'cape-may-gems'), {
      slug: 'cape-may-gems',
      resource_type: 'board',
      target_id: 'wizard-board-1',
      owner_user_id: ownerUid,
      primary: true,
    });
  });
  const visitorDatabase = testEnvironment.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(visitorDatabase, 'public_board_routes', 'cape-may-gems')));

  const ownerDatabase = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(ownerDatabase, 'public_board_routes', 'another-name'), {
    target_id: 'wizard-board-1',
  }));
});

test('normal board saves preserve but cannot change a server-managed custom slug', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'boards', 'wizard-board-1'),
      personalWizardBoard({ custom_slug: 'cape-may-gems', server_updated_at: new Date() }),
    );
  });
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ custom_slug: 'cape-may-gems', title: 'Updated title' }),
  ));
  await assertFails(setDoc(
    doc(database, 'boards', 'wizard-board-1'),
    personalWizardBoard({ custom_slug: 'stolen-or-unregistered' }),
  ));
});

test('collection creation requires at least one selected board', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();

  await assertFails(setDoc(
    doc(database, 'board_collections', 'collection-1'),
    publicBoardCollection({ board_ids: [] }),
  ));
});

test('collection owner can rename, reorder, empty and refill while preserving URLs', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const reference = doc(database, 'board_collections', 'collection-1');
  await testEnvironment.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'board_collections', 'collection-1'), publicBoardCollection({ custom_slug:'music-link', server_updated_at:new Date() }));
  });
  await assertSucceeds(updateDoc(reference, {title:'Renamed',description:'New description',board_ids:['b','a'],server_updated_at:serverTimestamp()}));
  await assertSucceeds(updateDoc(reference, {board_ids:[],server_updated_at:serverTimestamp()}));
  await assertSucceeds(updateDoc(reference, {board_ids:['a'],server_updated_at:serverTimestamp()}));
  const value=(await getDoc(reference)).data();
  assert.equal(value.slug,'favorite-places');assert.equal(value.custom_slug,'music-link');
  await assertFails(updateDoc(reference, {custom_slug:'unregistered',server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(reference, {owner_user_id:'other',server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(reference, {created_at_iso:'changed',server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(reference, {title:'x'.repeat(101),server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(reference, {board_ids:Array.from({length:51},(_,i)=>`b-${i}`),server_updated_at:serverTimestamp()}));
});

test('deleting a collection preserves every board and denies visitors and other users', async () => {
  await testEnvironment.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(),'board_collections','collection-1'),publicBoardCollection({server_updated_at:new Date()}));
    await setDoc(doc(context.firestore(),'boards','wizard-board-1'),personalWizardBoard({server_updated_at:new Date()}));
  });
  for (const db of [testEnvironment.unauthenticatedContext().firestore(),testEnvironment.authenticatedContext('other').firestore()]) {
    await assertFails(updateDoc(doc(db,'board_collections','collection-1'),{title:'Stolen',server_updated_at:serverTimestamp()}));
    await assertFails(deleteDoc(doc(db,'board_collections','collection-1')));
  }
  const database=testEnvironment.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(deleteDoc(doc(database,'board_collections','collection-1')));
  assert.equal((await getDoc(doc(database,'boards','wizard-board-1'))).exists(),true);
});

for (const kind of ['full', 'trailer']) {
  const prefix = kind === 'full' ? 'social' : 'trailer';
  for (const visibility of ['private', 'public']) {
    test(`owner attaches both ${kind} formats to a ${visibility} legacy board without rewriting it`, async () => {
      const stored = personalWizardBoard({
        visibility,
        photoStudioDraft: visibility === 'private',
        // Server metadata and older content must survive a video-only save.
        trailerVideoScriptUpdatedAt: '2026-09-11T16:58:53.349Z',
        description: 'An older description. '.repeat(30),
        cards: Array.from({ length: 12 }, (_, i) => ({ id: `card-${i}`, notes: 'Existing content' })),
      });
      await testEnvironment.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'boards', stored.id), stored);
      });
      const generatedAt = '2026-09-11T17:00:00.000Z';
      const patch = boardVideoMetadataPatch({
        ...stored,
        [`${prefix}VideoUrl`]: 'https://example.test/phone.mp4',
        [`${prefix}VideoMimeType`]: 'video/mp4',
        [`${prefix}VideoUpdatedAt`]: generatedAt,
        [`${prefix}VideoRenderVersion`]: 'render-v1',
        [`${prefix}VideoRatio`]: 'vertical',
        [`${prefix}VideoAudioTrackId`]: 'none',
        [`${prefix}VideoAudioVolume`]: 0.2,
        [`${prefix}VideoNarrationEnabled`]: true,
        [`${prefix}LandscapeVideoUrl`]: 'https://example.test/landscape.mp4',
        [`${prefix}LandscapeVideoMimeType`]: 'video/mp4',
        [`${prefix}LandscapeVideoUpdatedAt`]: generatedAt,
        [`${prefix}LandscapeVideoRenderVersion`]: 'render-v1',
        [`${prefix}LandscapeVideoDurationSeconds`]: 18.9,
        trailerVideoScript: 'A short trailer hook.',
        trailerVideoCardIds: ['card-0'],
        trailerVideoSourceFingerprint: 'fingerprint',
        trailerVideoDurationSeconds: 18.9,
        stackNarratorVoiceId: 'personal-voice:voice1',
      }, kind);
      const update = { ...patch, server_updated_at: serverTimestamp() };
      const ownerRef = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
      await assertSucceeds(updateDoc(ownerRef, update));
      const saved = (await getDoc(ownerRef)).data();
      assert.equal(saved.visibility, visibility);
      assert.equal(saved.photoStudioDraft, stored.photoStudioDraft);
      assert.equal(saved.trailerVideoScriptUpdatedAt, stored.trailerVideoScriptUpdatedAt);
      assert.deepEqual(saved.cards, stored.cards);
      assert.equal(saved.description, stored.description);
      assert.equal(saved.updated_at_iso, stored.updated_at_iso);
      assert.equal(saved[`${prefix}VideoUrl`], patch[`${prefix}VideoUrl`]);
      assert.equal(saved[`${prefix}LandscapeVideoUrl`], patch[`${prefix}LandscapeVideoUrl`]);

      for (const context of [testEnvironment.unauthenticatedContext(), testEnvironment.authenticatedContext('outsider')]) {
        await assertFails(updateDoc(doc(context.firestore(), 'boards', stored.id), {
          ...update, [`${prefix}VideoUrl`]: 'https://example.test/unauthorized.mp4',
        }));
      }
      await assertFails(updateDoc(ownerRef, { ...update, owner_user_id: 'outsider' }));
      await assertFails(updateDoc(ownerRef, { ...update, [`${prefix}VideoUrl`]: 'https://example.test/changed.mp4', visibility: visibility === 'private' ? 'public' : 'private' }));
      await assertFails(updateDoc(ownerRef, { ...update, [`${prefix}VideoUrl`]: 123 }));
      await assertFails(updateDoc(ownerRef, { ...update, [`${prefix}VideoAudioVolume`]: 0.9 }));
      if (kind === 'full') {
        await assertFails(updateDoc(ownerRef, { ...update, socialVideoMimeType: 123 }));
      }

      // Deleting from My Videos must also work with callable-written fields present.
      const clear = {
        [`${prefix}VideoUrl`]: '', [`${prefix}VideoMimeType`]: '',
        [`${prefix}VideoUpdatedAt`]: '', [`${prefix}VideoRenderVersion`]: '',
        [`${prefix}LandscapeVideoUrl`]: '', [`${prefix}LandscapeVideoMimeType`]: '',
        [`${prefix}LandscapeVideoUpdatedAt`]: '', [`${prefix}LandscapeVideoRenderVersion`]: '',
        [`${prefix}LandscapeVideoDurationSeconds`]: 0,
        updated_at_iso: generatedAt, server_updated_at: serverTimestamp(),
      };
      await assertFails(updateDoc(doc(testEnvironment.authenticatedContext('outsider').firestore(), 'boards', stored.id), clear));
      await assertSucceeds(updateDoc(ownerRef, clear));
      assert.equal((await getDoc(ownerRef)).data()[`${prefix}VideoUrl`], '');
    });
  }
}


test('Unlisted is readable by direct link but cannot be enumerated, while owners retain access', async () => {
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const guest = testEnvironment.unauthenticatedContext().firestore();
  const stranger = testEnvironment.authenticatedContext('stranger').firestore();
  await assertSucceeds(setDoc(doc(owner, 'boards', 'unlisted-board'), personalWizardBoard({ id: 'unlisted-board', visibility: 'unlisted' })));
  await assertSucceeds(setDoc(doc(owner, 'boards', 'public-board'), personalWizardBoard({ id: 'public-board' })));
  for (const database of [guest, stranger]) {
    await assertSucceeds(getDoc(doc(database, 'boards', 'unlisted-board')));
    await assertFails(getDocs(query(collection(database, 'boards'), where('visibility', '==', 'unlisted'))));
    await assertFails(getDocs(query(collection(database, 'boards'), where('visibility', 'in', ['public', 'unlisted']))));
    const publicBoards = await assertSucceeds(getDocs(query(collection(database, 'boards'), where('visibility', '==', 'public'))));
    assert.deepEqual(publicBoards.docs.map(d => d.id), ['public-board']);
    await assertFails(updateDoc(doc(database, 'boards', 'unlisted-board'), { title: 'Changed' }));
  }
  const owned = await assertSucceeds(getDocs(query(collection(owner, 'boards'), where('owner_user_id', '==', ownerUid))));
  assert.deepEqual(owned.docs.map(d => d.id).sort(), ['public-board', 'unlisted-board']);
  const hidden = await assertSucceeds(getDocs(query(collection(owner, 'boards'),
    where('owner_user_id', '==', ownerUid), where('visibility', 'in', ['private', 'unlisted']))));
  assert.deepEqual(hidden.docs.map(d => d.id), ['unlisted-board']);
});

test('all visibility transitions preserve direct access and paid Private rules', async () => {
  await testEnvironment.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'users', ownerUid), { role: 'member', pricingPlan: 'creator', subscriptionStatus: 'active' });
  });
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const guest = testEnvironment.unauthenticatedContext().firestore();
  const reference = doc(owner, 'boards', 'transitions');
  await assertSucceeds(setDoc(reference, personalWizardBoard({ id: 'transitions' })));
  for (const from of ['public', 'unlisted', 'private']) {
    for (const visibility of ['public', 'unlisted', 'private']) {
      await assertSucceeds(updateDoc(reference, { visibility: from, updated_at_iso: new Date().toISOString(), server_updated_at: serverTimestamp() }));
      await assertSucceeds(updateDoc(reference, { visibility, updated_at_iso: new Date().toISOString(), server_updated_at: serverTimestamp() }));
      await assertSucceeds(getDoc(reference));
      if (visibility === 'private') await assertFails(getDoc(doc(guest, 'boards', 'transitions')));
      else await assertSucceeds(getDoc(doc(guest, 'boards', 'transitions')));
    }
  }
});

test('a free Photo Studio draft can be shared Unlisted without becoming Public', async () => {
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const reference = doc(owner, 'boards', 'unlisted-photos');
  await assertSucceeds(setDoc(reference, personalWizardBoard({ id: 'unlisted-photos', visibility: 'private', photoStoryBoard: true, photoStudioDraft: true })));
  await assertSucceeds(updateDoc(reference, { visibility: 'unlisted', photoStudioDraft: false, updated_at_iso: new Date().toISOString(), server_updated_at: serverTimestamp() }));
  const board = (await getDoc(reference)).data();
  assert.equal(board.visibility, 'unlisted');
  assert.equal(board.photoStudioDraft, false);
  await assertSucceeds(setDoc(reference, { ...board, title: 'Updated unlisted story', server_updated_at: serverTimestamp() }));
  await assertFails(updateDoc(reference, { visibility: 'private', server_updated_at: serverTimestamp() }));
});


test('legacy full saves cannot accidentally convert Unlisted to Public, while current saves and explicit changes work', async () => {
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const reference = doc(owner, 'boards', 'old-client');
  const board = personalWizardBoard({ id: 'old-client', visibility: 'unlisted' });
  await assertSucceeds(setDoc(reference, board));
  await assertFails(setDoc(reference, { ...board, visibility: 'public', title: 'Old client edit' }));
  await assertSucceeds(setDoc(reference, { ...board, visibility: 'public', title: 'Current client edit', visibility_schema_version: 1 }));
  await assertSucceeds(updateDoc(reference, { visibility: 'unlisted', updated_at_iso: new Date().toISOString(), server_updated_at: serverTimestamp() }));
  await assertSucceeds(updateDoc(reference, { visibility: 'public', updated_at_iso: new Date().toISOString(), server_updated_at: serverTimestamp() }));
});

for (const visibility of ['public', 'unlisted', 'private']) {
  for (const kind of ['standard', 'walking-tour']) {
    test(`adding a Talking Card preserves historical fields on a ${visibility} ${kind} board`, async () => {
      const stored = personalWizardBoard({ visibility, kind, title: 'An older board title. '.repeat(20),
        description: 'Historical description. '.repeat(300), imageUrl: 'https://example.com/old.jpg',
        server_updated_at: new Date(), legacy_field: 'preserve', cards: [{ id: 'original', title: 'Original card' }] });
      await testEnvironment.withSecurityRulesDisabled(async c => {
        await setDoc(doc(c.firestore(), 'users', ownerUid), { pricingPlan: 'creator', subscriptionStatus: 'active' });
        await setDoc(doc(c.firestore(), 'boards', stored.id), stored);
      });
      const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
      const added = { id: 'guide', title: 'Guide', conversation: {
        version: 1, provider: 'atlas', atlasId: 'private-guide', openingMessage: 'Ask me a question.', ctaLabel: 'Talk to me',
      } };
      const patch = { ...boardStudioPatch({ ...stored, cards: [...stored.cards, added],
        socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '', trailerVideoRenderVersion: '',
        trailerLandscapeVideoRenderVersion: '', trailerVideoSourceFingerprint: '', updated_at_iso: new Date().toISOString(),
      }, 'cards'), server_updated_at: serverTimestamp() };
      await assertSucceeds(updateDoc(reference, patch));
      const saved = (await getDoc(reference)).data();
      assert.deepEqual(saved.cards, [...stored.cards, added]);
      for (const field of ['description', 'title', 'kind', 'visibility', 'legacy_field']) assert.equal(saved[field], stored[field]);
      await assertFails(updateDoc(reference, { ...patch, description: 'New over-limit description. '.repeat(300) }));
      await assertFails(updateDoc(reference, { ...patch, title: 'New over-limit title. '.repeat(20) }));
      await assertFails(updateDoc(doc(testEnvironment.authenticatedContext('outsider').firestore(), 'boards', stored.id), patch));
    });
  }
}


test('an owner can save an event guide reference and its dataset stays server-only', async () => {
  const stored = personalWizardBoard({ id: 'event-card-board', visibility: 'unlisted' });
  const owner = testEnvironment.authenticatedContext(ownerUid).firestore();
  const reference = doc(owner, 'boards', stored.id);
  await assertSucceeds(setDoc(reference, stored));
  const datasetId = 'e'.repeat(64);
  const conversation = {
    version: 1, provider: 'atlas', atlasId: 'amy', openingMessage: 'Welcome to CES.',
    event: { datasetId, name: 'CES 2027', startDate: '2027-01-05', endDate: '2027-01-09',
      emailDesign: { theme: 'spotlight', bannerUrl: 'https://example.org/banner.jpg' },
      timeZone: 'America/Los_Angeles', informationUrl: '', privacyUrl: '', travelMinutes: 30 },
  };
  const patch = boardStudioPatch({
    ...stored, cards: [{ id: 'event', title: 'Amy', conversation }], updated_at_iso: new Date().toISOString(),
    socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '', trailerVideoRenderVersion: '',
    trailerLandscapeVideoRenderVersion: '', trailerVideoSourceFingerprint: '',
  }, 'cards');
  await assertSucceeds(updateDoc(reference, { ...patch, server_updated_at: serverTimestamp() }));
  assert.deepEqual((await getDoc(reference)).data().cards[0].conversation, conversation);
  const dataset = doc(owner, 'event_guide_datasets', datasetId);
  await assertFails(getDoc(dataset));
  await assertFails(setDoc(dataset, { owner: ownerUid, data: {} }));
});

test('every board save rule uses the shared title and description limits', () => {
  const boardRules = firestoreRules.split('match /boards/{boardId}')[1].split('\n    match /')[0];
  const titleLimits = [...boardRules.matchAll(/(?:request\.resource\.data\.title\.size\(\) <= |validDetailsString\('title', )(\d+)/g)].map(match => Number(match[1]));
  const descriptionLimits = [...boardRules.matchAll(/(?:request\.resource\.data\.description\.size\(\) <= |validDetailsString\('description', )(\d+)/g)].map(match => Number(match[1]));
  assert.ok(titleLimits.length > 0 && descriptionLimits.length > 0);
  assert.deepEqual([...new Set(titleLimits)], [boardContentLimits.title]);
  assert.deepEqual([...new Set(descriptionLimits)], [boardContentLimits.description]);
});

for (const visibility of ['public', 'unlisted', 'private']) {
  for (const kind of ['standard', 'walking-tour']) {
    test(`long titles and descriptions save with a Talking Card on a ${visibility} ${kind} board`, async () => {
      await testEnvironment.withSecurityRulesDisabled(async c => {
        await setDoc(doc(c.firestore(), 'users', ownerUid), { pricingPlan: 'creator', subscriptionStatus: 'active' });
      });
      const stored = personalWizardBoard({ visibility, kind, title: 'T'.repeat(boardContentLimits.title),
        description: 'D'.repeat(boardContentLimits.description) });
      const reference = doc(testEnvironment.authenticatedContext(ownerUid).firestore(), 'boards', stored.id);
      await assertSucceeds(setDoc(reference, stored));
      const guide = { id: 'talking-guide', title: 'Guide', conversation: {
        provider: 'atlas', atlasId: 'private-guide', openingMessage: 'Ask me about the board.',
      } };
      const edited = { ...stored, cards: [guide], updated_at_iso: new Date().toISOString(),
        socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '', trailerVideoRenderVersion: '',
        trailerLandscapeVideoRenderVersion: '', trailerVideoSourceFingerprint: '',
        showCardNumbers: true, insideCardsDisplay: 'nested', photoStudioDraft: false };
      for (const saveKind of ['cards', 'script', 'cover', 'settings']) {
        await assertSucceeds(updateDoc(reference, {
          ...boardStudioPatch(edited, saveKind), server_updated_at: serverTimestamp(),
        }));
      }
      await assertSucceeds(updateDoc(reference, { ...boardDetailsPatch(edited, {
        ...edited, title: 'N'.repeat(boardContentLimits.title), description: 'E'.repeat(boardContentLimits.description),
      }), server_updated_at: serverTimestamp() }));
      const saved = (await getDoc(reference)).data();
      assert.equal(saved.title, 'N'.repeat(boardContentLimits.title));
      assert.equal(saved.description, 'E'.repeat(boardContentLimits.description));
      assert.deepEqual(saved.cards, [guide]);
      await assertFails(updateDoc(reference, { ...boardDetailsPatch(saved, {
        ...saved, title: 'x'.repeat(boardContentLimits.title + 1), updated_at_iso: new Date().toISOString(),
      }), server_updated_at: serverTimestamp() }));
      await assertFails(updateDoc(reference, { ...boardDetailsPatch(saved, {
        ...saved, description: 'x'.repeat(boardContentLimits.description + 1), updated_at_iso: new Date().toISOString(),
      }), server_updated_at: serverTimestamp() }));
    });
  }
}

test('sponsorship defaults save atomically with cards and only the board owner can change them', async () => {
  const database = testEnvironment.authenticatedContext(ownerUid).firestore();
  const ref = doc(database, 'boards', 'wizard-board-1');
  const sponsor = { name: 'William Penn Foundation', message: 'Our conversation is supported by the William Penn Foundation of Philadelphia.' };
  await assertSucceeds(setDoc(ref, personalWizardBoard({ sponsorship: sponsor })));
  await assertSucceeds(setDoc(ref, personalWizardBoard({ sponsorship: sponsor, title: 'Updated sponsored board' })));
  const patch = boardStudioPatch({ cards: [], sponsorship: sponsor, socialVideoRenderVersion: '', socialLandscapeVideoRenderVersion: '', trailerVideoRenderVersion: '', trailerLandscapeVideoRenderVersion: '', trailerVideoSourceFingerprint: '', updated_at_iso: new Date().toISOString() }, 'cards');
  await assertSucceeds(updateDoc(ref, { ...patch, server_updated_at: serverTimestamp() }));
  assert.deepEqual((await getDoc(ref)).data().sponsorship, sponsor);
  const foreign = doc(testEnvironment.authenticatedContext('different-user').firestore(), 'boards', 'wizard-board-1');
  await assertFails(updateDoc(foreign, { ...patch, sponsorship: null, studioSaveNonce: crypto.randomUUID(), server_updated_at: serverTimestamp() }));
  for (const invalid of [{ name: 'Sponsor', message: 'x'.repeat(501) }, { name: '', message: 'A message' }, { name: 'Sponsor', message: 'A message', enabled: true }, 'wrong type']) {
    await assertFails(updateDoc(ref, { ...patch, sponsorship: invalid, studioSaveNonce: crypto.randomUUID(), server_updated_at: serverTimestamp() }));
  }
  const banner = { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/wizard-board-1/${'a'.repeat(64)}.png`, url: 'https://sponsor.example', width: 1200, height: 300 };
  await assertSucceeds(updateDoc(ref, { ...patch, sponsorship: { ...sponsor, banner }, studioSaveNonce: crypto.randomUUID(), server_updated_at: serverTimestamp() }));
  for (const invalid of [{ ...banner, url: 'javascript:alert(1)' }, { ...banner, width: 99999 }, { ...banner, storagePath: '../private.png' }, { ...banner, extra: true }]) {
    await assertFails(updateDoc(ref, { ...patch, sponsorship: { ...sponsor, banner: invalid }, studioSaveNonce: crypto.randomUUID(), server_updated_at: serverTimestamp() }));
  }
  await assertSucceeds(updateDoc(ref, { ...patch, sponsorship: null, studioSaveNonce: crypto.randomUUID(), server_updated_at: serverTimestamp() }));
});

test('Mastermind config is additive, typed, owner-controlled and survives focused settings saves', async () => {
  const database=testEnvironment.authenticatedContext(ownerUid).firestore(),ref=doc(database,'boards','wizard-board-1');
  const initial={...personalWizardBoard({socialVideoRenderVersion:'',socialLandscapeVideoRenderVersion:'',trailerVideoRenderVersion:'',trailerLandscapeVideoRenderVersion:'',trailerVideoSourceFingerprint:'',showCardNumbers:true,insideCardsDisplay:'nested',askVisitorLanguage:false,photoStudioDraft:false}),mastermind:{enabled:true,hostCardId:'host-card'}};
  const batch=writeBatch(database);batch.set(ref,initial);batch.delete(doc(database,'users',ownerUid,'board_wizard_drafts','wizard-board-1'));await assertSucceeds(batch.commit());
  await assertSucceeds(updateDoc(ref,{...boardStudioPatch({...initial,mastermind:{enabled:true,hostCardId:'another-host'},updated_at_iso:new Date().toISOString()},'settings'),server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(ref,{...boardStudioPatch({...initial,mastermind:{enabled:'yes',hostCardId:'host'},updated_at_iso:new Date().toISOString()},'settings'),server_updated_at:serverTimestamp()}));
  await assertFails(updateDoc(ref,{...boardStudioPatch({...initial,mastermind:{enabled:true,hostCardId:'../other',key:'private-secret'},updated_at_iso:new Date().toISOString()},'settings'),server_updated_at:serverTimestamp()}));
  const cards = [{ id: 'host-card', title: 'Guide', conversation: { provider:'atlas', atlasId:'guide' } }];
  const cardPatch = (cards) => ({...boardStudioPatch({...initial, cards}, 'cards'), server_updated_at:serverTimestamp()});
  await assertSucceeds(updateDoc(ref, cardPatch(cards)));
  await assertFails(updateDoc(ref, {...cardPatch([]), mastermind:{enabled:true,hostCardId:'new-host'}}));
  await assertSucceeds(updateDoc(ref, {...cardPatch([]),mastermind:null}));
  assert.equal((await getDoc(ref)).data().mastermind, null);
  const other=testEnvironment.authenticatedContext('another-user').firestore();await assertFails(updateDoc(doc(other,'boards','wizard-board-1'),{mastermind:{enabled:false,hostCardId:'host'}}));
});
