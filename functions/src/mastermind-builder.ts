import { createHash, randomUUID } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { getDownloadURL } from 'firebase-admin/storage';
import { db, storage } from './firebase';
import { slugify } from './utils';
import { transferText } from './talking-card-transfer-model';
import { characterFrom, normalizePlan, requireInput, rosterRequest } from './mastermind-builder-model';
import {
  availableVoices,
  builderVoiceKey,
  paintPortrait,
  proposeRoster,
  writeCharacter,
} from './mastermind-builder-provider';
import { boardRecord, createMember, knowledgeMarkdown, type Material } from './mastermind-board';
import { reserveUsage } from './mastermind-vertex';
import { buildSummary } from './mastermind-builder-types';
import type {
  BuilderResult,
  BuildStage,
  BuildView,
  Character,
  CouncilPlan,
} from './mastermind-builder-types';

type Unit = { index: number; stage: BuildStage };
type Build = BuildView & { uid: string; queue: Unit[]; failures: Unit[]; task: string; lease: number; recovered?: boolean };
type Data = FirebaseFirestore.DocumentData;
type Tx = FirebaseFirestore.Transaction;
const builds = db.collection('mastermind_builds');
const tasks = db.collection('mastermind_build_tasks');
const region = 'us-central1';
const progress = (j: Build): BuildView => ({
  id: j.id,
  plan: j.plan,
  rows: j.rows,
  pending: j.queue,
  updated: j.updated,
  state: j.state,
  revision: j.revision,
});
const members = (id: string, i: number) => builds.doc(id).collection('members').doc(String(i));

function owned(data: Data | undefined, uid: string): Build {
  if (!data || data.uid !== uid || data.state === 'cancelled')
    throw new HttpsError('not-found', 'This Mastermind draft could not be found.');
  return data as Build;
}
function eligible(profile: Data) {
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
      'A plan with private Wiki creation is required to create a Mastermind.',
    );
  }
}
async function reserveBuild(tx: Tx, uid: string, units: Unit[]) {
  const ref = db.collection('mastermind_usage').doc(new Date().toISOString().slice(0, 10) + '-' + uid);
  const usage = (await tx.get(ref)).data() || {};
  const characters = (usage.characters || 0) + units.filter((u) => u.stage === 'character').length;
  const portraits = (usage.portraits || 0) + units.filter((u) => u.stage === 'portrait').length;
  if (characters > 100 || portraits > 100)
    throw new HttpsError(
      'resource-exhausted',
      'Each creator can request up to 100 character files and 100 portraits daily, including retries. Try a smaller group or return after midnight UTC.',
    );
  tx.set(ref, { characters, portraits }, { merge: true });
}
function queueTask(tx: Tx, job: Build) {
  job.updated = Date.now();
  job.lease = 0;
  job.task = '';
  if (!job.queue.length) {
    job.state = job.failures.length ? 'attention' : 'ready';
  } else {
    job.state = 'working';
    const next = tasks.doc();
    job.task = next.id;
    tx.create(next, { id: job.id, revision: job.revision });
  }
  tx.set(builds.doc(job.id), job);
}
async function putMaterial(id: string, i: number, name: string, character: Character): Promise<Material> {
  const body = Buffer.from(knowledgeMarkdown(name, character));
  const path = 'mastermind-builds/' + id + '/' + i + '-' + randomUUID() + '.md';
  await storage.bucket().file(path).save(body, { resumable: false, contentType: 'text/markdown' });
  return { character, path, bytes: body.byteLength };
}
export async function generateUnit(job: BuildView, unit: Unit): Promise<Material | string> {
  const { id, plan } = job;
  const { index, stage } = unit;
  if (stage === 'character') {
    return putMaterial(id, index, plan.people[index].name, await writeCharacter(plan, index));
  }
  const photo = await paintPortrait(plan, index);
  const file = storage.bucket().file('mastermind-builds/' + id + '/' + index + '-' + randomUUID() + '.jpg');
  await file.save(photo, {
    resumable: false,
    metadata: { contentType: 'image/jpeg', metadata: { firebaseStorageDownloadTokens: randomUUID() } },
  });
  return getDownloadURL(file);
}

async function generateWithBackoff(job: BuildView, unit: Unit, generate: typeof generateUnit) {
  const began = Date.now();
  try {
    return await generate(job, unit);
  } catch (e) {
    // A rejected request has no result to save. Never repeat a paid call on
    // ambiguous timeouts or on a storage error after generation.
    if (Date.now() - began > 50000 || ![429, 503].includes((e as Data)?.status)) throw e;
    await new Promise((resolve) => setTimeout(resolve, 1500 + Math.random() * 2500));
    return generate(job, unit);
  }
}

// A task processes one small group, then atomically checkpoints the results
// and enqueues the next group. Event redelivery cannot commit stale work.
export async function workTask(task: string, id: string, generate = generateUnit) {
  const ref = builds.doc(id);
  const current = await db.runTransaction(async (tx) => {
    const j = (await tx.get(ref)).data() as Build | undefined;
    if (!j || j.state !== 'working' || j.task !== task) {
      tx.delete(tasks.doc(task));
      return;
    }
    if (j.lease > Date.now()) throw new Error('Task is leased. Retry after expiry.');
    const lease = Date.now() + 210000;
    tx.update(ref, { lease });
    return { ...j, lease };
  });
  if (!current) return;
  const group = current.queue.slice(0, 3);
  const results = await Promise.allSettled(
    group.map((unit) => generateWithBackoff(progress(current), unit, generate)),
  );
  const discarded = await db.runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data() as Build;
    if (job.task !== task || !['working', 'paused'].includes(job.state)) {
      tx.delete(tasks.doc(task));
      return job.state;
    }
    if (current.lease !== job.lease) return;
    for (const [n, result] of results.entries()) {
      const unit = group[n];
      const row = job.rows[unit.index];
      if (result.status === 'fulfilled') {
        if (typeof result.value === 'string') row.image = result.value;
        else {
          tx.set(members(id, unit.index), result.value);
          row.written = true;
        }
      } else {
        console.warn('Mastermind step failed', {
          id,
          ...unit,
          status: result.reason?.status || result.reason?.code || 'invalid-output',
        });
        job.failures.push(unit);
        row.error = [row.error, unit.stage === 'portrait' ? 'Portrait' : 'Character file']
          .filter(Boolean)
          .join(' · ');
      }
    }
    job.queue.splice(0, group.length);
    job.recovered = false;
    tx.delete(tasks.doc(task));
    if (job.state === 'paused' && job.queue.length) {
      job.lease = 0;
      job.task = '';
      job.updated = Date.now();
      tx.set(ref, job);
    } else queueTask(tx, job);
  });
  if (discarded === 'cancelled')
    await storage.bucket().deleteFiles({ prefix: 'mastermind-builds/' + id + '/' });
}
export const runMastermindBuild = onDocumentCreated(
  {
    document: 'mastermind_build_tasks/{taskId}',
    region,
    // Recovery is bounded by the draft controller. Eventarc's unbounded
    // retries could repeat billable generations after a lost checkpoint.
    retry: false,
    timeoutSeconds: 180,
    memory: '1GiB',
    maxInstances: 3,
    concurrency: 1,
  },
  (event) => workTask(event.params.taskId, event.data!.get('id')),
);

async function finish(id: string, uid: string, profile: Data, revision: number) {
  const ref = builds.doc(id);
  const other = await db
    .collection('boards')
    .where('owner_user_id', '==', uid)
    .select('owner_public_slug')
    .limit(10)
    .get();
  const existing = other.docs
    .map((d) => d.get('owner_public_slug'))
    .find((s) => typeof s === 'string' && /^[a-z0-9-]{2,80}$/.test(s));
  const slug =
    existing ||
    slugify(String(profile.displayName || 'member'))
      .slice(0, 60)
      .replace(/-+$/, '') +
      '-' +
      uid.replace(/\W/g, '').slice(0, 7).toLowerCase();
  return db.runTransaction(async (tx) => {
    const job = owned((await tx.get(ref)).data(), uid);
    if (job.state === 'saved') return progress(job);
    requireInput(
      job.state === 'ready' && job.revision === revision && job.rows.every((r) => r.written && r.image),
      'Refresh and review the completed cards before saving.',
    );
    const snapshots = await tx.getAll(...job.rows.map((_, i) => members(id, i)));
    const materials = snapshots.map((d) => d.data() as Material);
    requireInput(
      materials.every((m) => m?.character && m.path),
      'Some character files are incomplete. Retry them before saving.',
    );
    const board = boardRecord(job, uid, profile, materials, slug);
    materials.forEach((m, i) => createMember(tx, job, uid, i, m));
    tx.create(db.collection('boards').doc(id), board);
    job.state = 'saved';
    job.updated = Date.now();
    tx.set(ref, job);
    return progress(job);
  });
}

export async function builderCommand(
  uid: string,
  data: Data,
  voices = availableVoices,
  put = putMaterial,
): Promise<BuilderResult> {
  const action = data.action;
  if (action === 'list') {
    const list = await builds.where('uid', '==', uid).select('state', 'plan.title', 'rows', 'queue', 'updated').get();
    return {
      jobs: list.docs
        .filter((d) => !['saved', 'cancelled'].includes(d.get('state')))
        .sort((a, b) => b.get('updated') - a.get('updated'))
        .map((d) => buildSummary({
          id: d.id, plan: { title: d.get('plan.title') }, state: d.get('state'),
          rows: d.get('rows'), pending: d.get('queue'), updated: d.get('updated'),
        })),
    };
  }
  const profile = (await db.collection('users').doc(uid).get()).data() || {};
  if (!['cancel', 'pause', 'status', 'read'].includes(action)) eligible(profile);
  if (action === 'plan') {
    const prompt = transferText(data.prompt, 1500);
    requireInput(prompt, 'Describe the people you want to meet.');
    const scope = String(data.scope || '');
    requireInput(
      ['', 'ten', 'broad', 'declaration', 'constitution', 'custom'].includes(scope),
      'Choose a valid group.',
    );
    const request = rosterRequest(prompt, scope === 'custom' ? 'ten' : scope);
    if (request.choices) return { choices: true };
    await reserveUsage(uid, 'plans', 1);
    const ids = await voices();
    const proposal = request.preset || (await proposeRoster(prompt, request.count, request.all));
    const raw = {
      ...proposal,
      people: proposal.people.map((p) => ({ ...p, manual: false, voiceId: '' })),
      mode: data.mode,
      art: data.art,
      host: -1,
    } as CouncilPlan;
    if (scope === 'custom') {
      raw.title = 'My Mastermind';
      raw.description = '';
      raw.people = raw.people.slice(0, 1);
    }
    return { plan: normalizePlan(raw, ids), voices: ids };
  }
  const nonce = String(data.nonce || '');
  const start = action === 'start';
  if (start) requireInput(/^[\w-]{16,80}$/.test(nonce), 'Please reopen this roster.');
  const id = start
    ? 'council-' +
      createHash('sha256')
        .update(uid + ':' + nonce)
        .digest('hex')
        .slice(0, 24)
    : String(data.id || '');
  requireInput(/^council-[a-f0-9]{24}$/.test(id), 'Invalid draft.');
  const ref = builds.doc(id);
  if (start) {
    const prior = (await ref.get()).data();
    if (prior) return { job: progress(owned(prior, uid)) };
    // Lock exactly the previewed voices, including after reordering.
    requireInput(
      Array.isArray(data.plan?.people) && data.plan.people.length <= 60,
      'Review the group before starting.',
    );
    const plan = normalizePlan(
      { ...data.plan, people: data.plan.people.map((p: Data) => ({ ...p, manual: true })) },
      await voices(),
    );
    const job: Build = {
      uid,
      id,
      plan,
      revision: 1,
      state: 'working',
      updated: Date.now(),
      task: '',
      lease: 0,
      failures: [],
      rows: plan.people.map(() => ({ written: false, image: '', error: '' })),
      queue: plan.people.flatMap((_, index) => [
        { index, stage: 'character' as const },
        { index, stage: 'portrait' as const },
      ]),
    };
    return {
      job: await db.runTransaction(async (tx) => {
        const previous = (await tx.get(ref)).data();
        if (previous) return progress(owned(previous, uid));
        await reserveBuild(tx, uid, job.queue);
        queueTask(tx, job);
        return progress(job);
      }),
    };
  }
  if (action === 'finish') return { job: await finish(id, uid, profile, data.revision) };
  const before = owned((await ref.get()).data(), uid);
  if (
    action === 'status' &&
    !(before.state === 'working' && before.updated < Date.now() - 240000 && before.lease < Date.now())
  ) {
    return { job: progress(before) };
  }
  const index = data.index;
  let material: Material | undefined;
  if (['read', 'edit', 'regenerate'].includes(action)) {
    requireInput(Number.isInteger(index) && before.rows[index], 'Choose a character.');
    if (action !== 'regenerate') {
      material = (await members(id, index).get()).data() as Material;
      requireInput(material?.character, 'This character is still being written.');
      if (action === 'read') return { character: material.character, voices: await voices() };
    }
  }
  if (['edit', 'regenerate'].includes(action)) {
    requireInput(
      ['ready', 'attention'].includes(before.state) && data.revision === before.revision,
      'Refresh this draft before editing.',
    );
    if (action === 'edit') {
      const person = before.plan.people[index];
      const ids = await voices();
      requireInput(ids.includes(data.voiceId), 'Please choose an available voice.');
      const next = characterFrom(data.character || {}, material!.character.sources);
      material = await put(id, index, person.name, next);
    }
  }
  const job = await db.runTransaction(async (tx) => {
    const current = owned((await tx.get(ref)).data(), uid);
    if (action === 'status') {
      if (current.state === 'working' && current.updated < Date.now() - 240000 && current.lease < Date.now()) {
        tx.delete(tasks.doc(current.task));
        if (current.recovered) {
          current.task = '';
          current.lease = 0;
          current.state = 'paused';
          current.revision++;
          tx.set(ref, current);
        } else {
          current.recovered = true;
          queueTask(tx, current);
        }
      }
      return progress(current);
    }
    requireInput(
      !['saved', 'cancelled'].includes(current.state) && current.revision === data.revision,
      'This draft changed elsewhere. Reopen it to continue.',
    );
    current.revision++;
    current.updated = Date.now();
    if (action === 'pause' || action === 'cancel') {
      requireInput(action === 'cancel' || current.state === 'working', 'This draft has stopped.');
      current.state = action === 'pause' ? 'paused' : 'cancelled';
      // A paused in-flight batch can still checkpoint. A cancelled one must
      // never commit or enqueue more work.
      if (action === 'cancel' || !current.lease) {
        current.task = '';
        current.lease = 0;
      }
      if (action === 'cancel') {
        current.rows.forEach((_, i) => tx.delete(members(id, i)));
        // Retain only the idempotency key so a delayed start cannot recreate a deleted draft.
        tx.set(ref, { state: 'cancelled', uid, updated: current.updated });
      } else tx.set(ref, current);
    } else if (action === 'resume' && current.state === 'paused') {
      if (current.task && current.lease > Date.now()) {
        current.state = 'working';
        tx.set(ref, current);
      } else queueTask(tx, current);
    } else if (action === 'edit' && material) {
      tx.set(members(id, index), material);
      current.plan.people[index].voiceId = data.voiceId;
      current.plan.people[index].manual = true;
      tx.set(ref, current);
    } else if ((action === 'retry' && current.state === 'attention') || action === 'regenerate') {
      const stage = data.stage;
      requireInput(
        action === 'retry' || stage === 'portrait' || stage === 'character',
        'Choose a part to regenerate.',
      );
      const queue = action === 'retry' ? current.failures : [{ index, stage }];
      await reserveBuild(tx, uid, queue);
      current.queue = queue;
      current.failures = current.failures.filter(
        (f) => !queue.some((q) => q.stage === f.stage && q.index === f.index),
      );
      current.rows.forEach((row, i) => {
        row.error = current.failures
          .filter((f) => f.index === i)
          .map((f) => (f.stage === 'portrait' ? 'Portrait' : 'Character file'))
          .join(' · ');
      });
      queueTask(tx, current);
    } else throw new HttpsError('failed-precondition', 'Refresh the draft to see the latest progress.');
    return progress(current);
  });
  if (action === 'cancel')
    await storage
      .bucket()
      .deleteFiles({ prefix: 'mastermind-builds/' + id + '/' })
      .catch(() => undefined);
  return { job };
}
export const mastermindBuilder = onCall(
  {
    region,
    timeoutSeconds: 150,
    memory: '512MiB',
    maxInstances: 6,
    secrets: [builderVoiceKey],
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to create a Mastermind.');
    try {
      return await builderCommand(request.auth.uid, request.data || {});
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error('Mastermind creator failed', {
        action: request.data?.action,
        code: (error as Data)?.code || (error as Data)?.status,
      });
      throw new HttpsError(
        'unavailable',
        'The creator could not complete that step. Your saved progress is safe. Please retry.',
      );
    }
  },
);
