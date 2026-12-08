#!/usr/bin/env node
// Create-only city import: default is a read-only plan; --apply publishes reviewed data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
const { cityBoardListingId, cityBoardListingPayload } = require('../functions/lib/city-board-listing.js');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const projectId = process.env.FIREBASE_PROJECT_ID || 'living-atlas-7622a';
const ownerUid = process.env.CITY_OWNER_UID;
const seed = JSON.parse(await readFile(new URL('../data/cities/atlantic-city.json', import.meta.url), 'utf8'));
const identityPath = new URL('../data/cities/atlantic-city-identities.json', import.meta.url);
const identities = JSON.parse(await readFile(identityPath, 'utf8'));
const hash = (value) => createHash('sha256').update(value).digest('hex').slice(0, 28);
const atlasId = 'city_atlantic_city_nj';
const now = new Date().toISOString();

function validate() {
  assert.equal(seed.atlas.slug, 'livingwiki-atlantic-city');
  assert.equal(seed.atlas.city_config.census_place_code, '02080');
  assert.equal(seed.boards.length, 5);
  assert.equal(new Set(seed.boards.map(b => b.id)).size, 5);
  for (const board of seed.boards) {
    assert.equal(board.place_ids.length, 5);
    assert.equal(new Set(board.place_ids).size, 5);
    assert(board.title.length <= 100);
    for (const id of board.place_ids) {
      const place = seed.places[id];
      assert(place, `Unknown place ${id}`);
      assert(place.title.length <= 90, `Long title: ${id}`);
      assert(place.subtitle.length <= 120, `Long subtitle: ${id}`);
      assert(place.notes.length >= 80, `Missing research: ${id}`);
      assert.equal(new URL(place.source_url).protocol, 'https:');
      const identity = identities[id];
      assert(identity?.placeId && identity?.googleMapsUrl, `Missing reviewed identity: ${id}`);
      assert(identity.lat > 39.30 && identity.lat < 39.41 && identity.lng > -74.50 && identity.lng < -74.39, `Outside Atlantic City: ${id}`);
    }
  }
  // Exercise the real discovery serializer: it must retain the verified Google
  // identity when resolving a cover, rather than replacing it with an editorial ID.
  for (const board of seed.boards.map(boardPayload)) {
    const listing = cityBoardListingPayload(board.id, board);
    assert.equal(listing.card_count, 5);
    assert.equal(new URL(listing.image_url).searchParams.get('placeId'), board.cards[0].externalPlaceId);
    assert(board.cards.every(card => card.imageUrl && card.placeId === card.externalPlaceId));
  }
}

function cardPayload(id, index, boardId) {
  const place = seed.places[id];
  const identity = identities[id];
  const imageUrl = identity.photoAvailable
    ? `https://us-central1-${projectId}.cloudfunctions.net/boardPlacePhoto?placeId=${encodeURIComponent(identity.placeId)}`
    : '';
  return {
    id: `card_${hash(`${boardId}__${id}`)}`, title: place.title, subtitle: place.subtitle,
    entityName: place.entity_name, entityType: 'place', type: 'place', scope: 'place', status: 'saved',
    notes: place.notes, shortSummary: place.short_summary.slice(0,160), sourceUrl: place.source_url,
    sourceTitle: place.source_title, sourceReviewedAt: seed.reviewed_on, rating: 0, rank: index + 1,
    placeId: identity.placeId, externalPlaceId: identity.placeId, googleMapsUrl: identity.googleMapsUrl,
    locationLat: identity.lat, locationLng: identity.lng, imageUrl, imageUrls: imageUrl ? [imageUrl] : [],
    imageSource: imageUrl ? 'search' : 'missing', imageIntent: 'place', imageContext: place.subtitle,
    mediaKind: 'none', videoIntent: false, videoSearchQuery: '', audioPreviewUrl: '',
    tags: ['atlantic-city', 'source-backed', 'local-guide'], stickers: [], relatedCards: [], childBoardId: '',
    tour: null, createdAt: now, updatedAt: now,
  };
}

function boardPayload(input, order) {
  const id = `city_seed_${hash(`${atlasId}__${input.id}__1`)}`;
  const cards = input.place_ids.map((placeId,index) => cardPayload(placeId,index,id));
  return {
    id, kind: 'standard', title: input.title, description: input.description, icon: input.icon, tone: 'teal',
    sortOrder: order, owner_user_id: 'livingwiki-system', owner_public_slug: 'livingwiki',
    owner_display_name: 'LivingWiki', owner_photo_url: '', owner_profile_icon: 'public', owner_profile_picture_type: 'icon',
    atlas_id: atlasId, generated_for_atlas_id: atlasId, visibility: 'public',
    editorial_status: 'published', city_listing_status: 'listed', publisher_type: 'livingwiki',
    city_board_category: input.category, city_feature_order: order, source_status: 'excluded',
    origin: 'editorial_seed', template_id: `atlantic-city-${input.id}`, template_version: '1.0',
    generation_key: `${atlasId}__editorial-${input.id}__1.0`, generator_version: 'source-backed-city-seed-1.0',
    imageUrl: cards.find(card => card.imageUrl)?.imageUrl || '', logoUrl: '', cards,
    showCardNumbers: true, insideCardsDisplay: 'nested', parentBoardId: '', parentCardId: '',
    backNote: `Local guide reviewed ${seed.reviewed_on}. Every card links to its supporting source. Check live operator pages for hours, admission and access.`,
    narrationStyle: 'storyteller', stackNarratorVoiceId: 'warm-storyteller',
    validation_summary: {
      requested_count: 5, verified_count: cards.length,
      unique_place_ids: new Set(cards.map(c => c.externalPlaceId)).size,
      all_have_coordinates: true, coordinate_count: cards.length, all_have_source_urls: true,
      validation_mode: 'source_backed_editorial', candidate_sources: ['official_web_sources', 'google_places_identity'], validated_at: now,
    },
    quality_status: 'not_scored', quality_warnings: [], deleted_at: null,
    created_by_user_id: 'livingwiki-system', approved_by_user_id: ownerUid || '',
    approved_at: admin.firestore.FieldValue.serverTimestamp(),
    created_at_iso: now, updated_at_iso: now, server_updated_at: admin.firestore.FieldValue.serverTimestamp(),
  };
}

validate();
if (args.includes('--validate-only')) {
  console.log(JSON.stringify({valid:true,boards:5,cards:25,uniquePlaces:Object.keys(seed.places).length}));
  process.exit(0);
}
assert(ownerUid, 'Set CITY_OWNER_UID to the existing platform city catalog owner.');
admin.initializeApp({projectId});
const db = admin.firestore();
try {
  const boards = seed.boards.map(boardPayload);
  const cityRef = db.collection('atlases').doc(atlasId);
  const result = await db.runTransaction(async tx => {
    // Recheck all city identities inside the create transaction; never overwrite another city.
    const publicCities = await tx.get(db.collection('atlases').where('is_public','==',true));
    const matches = publicCities.docs.filter(doc => {
      const city = doc.data();
      return city.slug === seed.atlas.slug || String(city.city_config?.city_name || '').toLowerCase() === 'atlantic city';
    });
    assert(matches.every(doc => doc.id === atlasId), 'Atlantic City already exists under a different ID; review before importing.');
    const refs = [cityRef, ...boards.map(b=>db.collection('boards').doc(b.id))];
    const existing = await tx.getAll(...refs);
    if (existing[0].exists) {
      assert.equal(existing[0].data().import_batch_id,'atlantic-city-reviewed-1.0','Existing city is not owned by this import.');
    }
    const pending = existing.flatMap((snapshot,i) => snapshot.exists ? [] : [i]);
    const plan = {projectId,apply,atlasId,slug:seed.atlas.slug,cityExists:existing[0].exists,boards:boards.map((b,i)=>({id:b.id,title:b.title,cards:b.cards.length,exists:existing[i+1].exists})),createCount:pending.length};
    if (apply) {
      for (const index of pending) {
        if (index === 0) tx.create(cityRef, {...seed.atlas,user_id:ownerUid,import_batch_id:'atlantic-city-reviewed-1.0',created_at:admin.firestore.FieldValue.serverTimestamp(),updated_at:admin.firestore.FieldValue.serverTimestamp()});
        else tx.create(refs[index],boards[index-1]);
      }
      if (pending.length) tx.create(db.collection('board_generation_audit').doc(),{action:'reviewed_city_seed_publish',atlas_id:atlasId,actor_user_id:ownerUid,board_ids:boards.map(b=>b.id),source_manifest:'data/cities/atlantic-city.json',reviewed_on:seed.reviewed_on,created_at:admin.firestore.FieldValue.serverTimestamp()});
    }
    return plan;
  });
  console.log(JSON.stringify(result,null,2));
  if (apply) {
    // Read back canonical documents. Listing and public-summary triggers project these normally.
    const stored = await db.getAll(...boards.map(b=>db.collection('boards').doc(b.id)));
    for (const doc of stored) {
      const listing = cityBoardListingPayload(doc.id,doc.data());
      assert.equal(listing.atlas_id,atlasId);
      assert.equal(listing.card_count,5);
    }
    assert((await cityRef.get()).exists);
    console.log(JSON.stringify({verifiedCity:true,verifiedPublicBoards:stored.length,listingIds:stored.map(b=>cityBoardListingId(atlasId,b.id))}));
  }
} finally { await admin.app().delete(); }
