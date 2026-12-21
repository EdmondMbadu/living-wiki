import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { db } from './firebase';
import { slugify, topicDocumentId } from './utils';
import { catalog, persona, requireInput } from './mastermind-builder-model';
import type { BuildView, Character } from './mastermind-builder-types';
import { transferKey, transferText } from './talking-card-transfer-model';
import { mastermindModel } from './mastermind-vertex';

export type Material = { character: Character; path: string; bytes: number };
export function knowledgeMarkdown(name: string, c: Character) {
  return [
    '# ' + name,
    '',
    ...c.facts.map((f) => '- ' + f),
    '',
    '## Areas of expertise',
    c.topics.join(', '),
    '',
    'AI-generated background for a LivingWiki portrayal. Check historical claims against primary sources.',
    ...(c.sources.length ? ['', '## References', ...c.sources] : []),
  ].join('\n');
}
function atlasId(id: string, i: number) {
  return 'mm_' + id + '_' + i;
}

export function boardRecord(
  view: BuildView,
  uid: string,
  owner: FirebaseFirestore.DocumentData,
  materials: Material[],
  slug: string,
) {
  const { plan, id, rows } = view;
  const iso = new Date().toISOString();
  const names = new Set(plan.people.map((p) => transferKey(p.name)));
  const nameParts = plan.people.map((p) => transferKey(p.name).split(' '));
  const counts = new Map<string, number>();
  for (const { character } of materials) {
    for (const key of new Set(character.aliases.map(transferKey)))
      counts.set(key, (counts.get(key) || 0) + 1);
  }
  const cards = plan.people.map((p, i) => {
    const c = materials[i].character;
    const imageUrl = rows[i].image;
    const aliases = c.aliases.filter((a) => {
      const key = transferKey(a);
      return (
        key &&
        !names.has(key) &&
        counts.get(key) === 1 &&
        !nameParts.some((parts, n) => n !== i && parts.includes(key))
      );
    });
    return {
      id: 'member-' + (i + 1),
      title: p.name,
      subtitle: p.role || c.topics.join(' · ').slice(0, 140),
      notes: c.bio,
      type: 'note',
      scope: 'place',
      status: 'saved',
      rating: 5,
      tags: ['talking-card', 'conversational-guide'],
      stickers: [],
      imageUrl,
      imageUrls: [imageUrl],
      narratorVoiceId: p.voiceId,
      stackNarration: c.narration,
      createdAt: iso,
      updatedAt: iso,
      conversation: {
        version: 1,
        provider: 'atlas',
        atlasId: atlasId(id, i),
        openingMessage: c.opening,
        starters: c.starters,
        transfer: {
          enabled: true,
          aliases,
          topics: c.topics,
          recommendFor: (p.role || c.topics.join(', ')).slice(0, 320),
        },
      },
    };
  });
  const board = {
    id,
    owner_user_id: uid,
    owner_public_slug: slug,
    owner_display_name: transferText(owner.displayName, 120) || 'LivingWiki creator',
    owner_photo_url: owner.profilePictureType === 'image' ? transferText(owner.photoURL, 2000) : '',
    owner_profile_icon: owner.profilePictureType === 'icon' ? transferText(owner.profileIcon, 64) : '',
    owner_profile_picture_type: ['image', 'icon'].includes(owner.profilePictureType)
      ? owner.profilePictureType
      : null,
    kind: 'standard',
    title: plan.title,
    description: plan.description,
    tone: 'teal',
    icon: 'groups',
    visibility: 'private',
    visibility_schema_version: 1,
    created_at_iso: iso,
    updated_at_iso: iso,
    server_updated_at: FieldValue.serverTimestamp(),
    like_count: 0,
    imageUrl: cards[plan.host]?.imageUrl || cards[0].imageUrl,
    ...(plan.host >= 0 ? { mastermind: { enabled: true, hostCardId: cards[plan.host].id } } : {}),
    backNote: '',
    logoUrl: '',
    logoLinkUrl: '',
    stackCtaLabel: '',
    stackCtaUrl: '',
    stickers: [],
    socialVideoUrl: '',
    socialVideoMimeType: '',
    socialVideoUpdatedAt: '',
    socialVideoRatio: 'vertical',
    cards,
  };
  requireInput(
    Buffer.byteLength(JSON.stringify(board)) < 940000,
    'This board is too large. Shorten some biographies or scripts.',
  );
  return board;
}

// Each member uses at most eight writes. All 60 members, the private board and
// the saved job fit in one commit. Never expose a board with missing avatars.
export function createMember(tx: Transaction, view: BuildView, uid: string, i: number, material: Material) {
  const { character: c, path, bytes } = material;
  const p = view.plan.people[i];
  const id = atlasId(view.id, i);
  const owner = { user_id: uid, atlas_id: id };
  const image = view.rows[i].image;
  const now = FieldValue.serverTimestamp();
  const voice = catalog.find((v) => v.id === p.voiceId)!;
  const label = p.role || c.topics[0];
  tx.create(db.collection('atlases').doc(id), {
    user_id: uid,
    wiki_type: 'person',
    response_perspective: 'first_person',
    name: p.name,
    slug: slugify(p.name) || id,
    description: c.bio,
    landing_summary: label,
    is_public: false,
    logo_url: image,
    hero_url: null,
    video_url: null,
    cover_color: null,
    default_answer_mode: 'wiki',
    chat_guide: { name: p.name, label, image_url: image, banner_url: null },
    persona_prompt: persona(view.plan, i, c),
    created_at: now,
    updated_at: now,
  });
  tx.create(db.collection('mastermind_generated').doc(id), { boardId: view.id, uid });
  tx.create(db.collection('atlas_integrations').doc(id), {
    atlas_id: id,
    updated_at: now,
    speech_voice: {
      source: 'catalog',
      provider: 'elevenlabs',
      provider_voice_id: voice.providerVoiceId,
      catalog_voice_id: voice.id,
      personal_voice_id: null,
      personal_voice_owner_id: null,
      name: voice.name,
      description: voice.description,
      preview_url: null,
      design_model: null,
      created_by: uid,
      created_at: now,
      updated_at: now,
    },
  });
  // Topic ids are scoped by account in the existing index. Include a unique
  // suffix so two boards with the same character never share knowledge.
  const topic = (slugify(p.name).slice(0, 30) || 'profile') + ' ' + id;
  const entries = [];
  const width = Math.ceil(c.facts.length / 3);
  for (let j = 0; j < c.facts.length; j += width) {
    const facts = c.facts.slice(j, j + width);
    const entry = {
      id: id + '_' + j,
      claim: facts.join(' '),
      topic,
      related_topics: c.topics,
      document_id: id,
      source: { page: 1, line_start: j + 3, line_end: j + 2 + facts.length },
    };
    entries.push(entry);
    tx.create(db.collection('knowledge_entries').doc(entry.id), {
      ...owner,
      ...entry,
      orphaned: false,
      created_at: now,
      last_updated: now,
    });
  }
  tx.create(db.collection('wiki_topics').doc(topicDocumentId(uid, topic)), {
    ...owner,
    name: topic,
    summary: c.bio,
    search_text: [p.name, p.role, c.bio, ...c.topics, ...c.facts].join(' '),
    retrieval_entries: entries,
    entry_ids: entries.map((e) => e.id),
    document_ids: [id],
    last_updated: now,
    summary_status: 'ready',
  });
  tx.create(db.collection('documents').doc(id), {
    ...owner,
    filename: (slugify(p.name) || 'member') + '-background.md',
    file_type: 'md',
    storage_path: path,
    source_type: 'file',
    source_url: null,
    status: 'indexed',
    processing_stage: 'indexed',
    processed_chunks: 1,
    total_chunks: 1,
    page_count: 1,
    wiki_pages_generated: 1,
    citation_count: entries.length,
    collection_id: null,
    uploaded_at: now,
    indexed_at: now,
    deleted_at: null,
    last_heartbeat_at: null,
    visible: true,
    mime_type: 'text/markdown',
    file_size: bytes,
    title: p.name + ' · Background',
    ai_usage: {
      model: mastermindModel,
      prompt_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      call_count: 0,
      compile_call_count: 0,
      summary_call_count: 0,
    },
  });
}
