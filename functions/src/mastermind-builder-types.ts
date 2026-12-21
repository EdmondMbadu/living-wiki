// Shared wire types. Keep credentials, file paths and per-person SOULs out of progress responses.
export interface MemberPlan {
  name: string;
  role: string;
  voiceId: string;
  manual: boolean;
  presentation: string;
  style: string;
}
export interface CouncilPlan {
  title: string;
  description: string;
  mode: 'historical' | 'advisory';
  art: 'classical' | 'illustrated' | 'cinematic';
  host: number;
  people: MemberPlan[];
}
export interface Character {
  bio: string;
  soul: string;
  opening: string;
  starters: string[];
  narration: string;
  topics: string[];
  aliases: string[];
  facts: string[];
  sources: string[];
}
export type BuildStage = 'character' | 'portrait';
export interface MemberProgress {
  image: string;
  written: boolean;
  error: string;
}
export interface BuildView {
  id: string;
  plan: CouncilPlan;
  state: 'working' | 'paused' | 'attention' | 'ready' | 'saved' | 'cancelled';
  rows: MemberProgress[];
  pending?: { index: number; stage: BuildStage }[];
  updated: number;
  revision: number;
}
export interface BuildSummary {
  id: string;
  state: BuildView['state'];
  title: string;
  count: number;
  ready: number;
  written: number;
  portraits: number;
  failed: number;
  updated: number;
}

// A replacement keeps the old asset until its successor is generated. Do not
// count a queued or failed replacement as complete just because the old file exists.
export function buildSummary(job: Pick<BuildView, 'id' | 'state' | 'rows' | 'pending' | 'updated'> &
  { plan: Pick<CouncilPlan, 'title'> }): BuildSummary {
  let ready = 0, written = 0, portraits = 0, failed = 0;
  const pending = new Set(job.pending?.map(unit => unit.index + ':' + unit.stage));
  job.rows.forEach((row, i) => {
    const text = row.written && !pending.has(i + ':character') && !row.error?.includes('Character file');
    const image = row.image && !pending.has(i + ':portrait') && !row.error?.includes('Portrait');
    if (text) written++;
    if (image) portraits++;
    if (row.error) failed++;
    else if (text && image) ready++;
  });
  return {
    id: job.id, title: job.plan.title, state: job.state, count: job.rows.length,
    ready, written, portraits, failed, updated: job.updated,
  };
}

export interface BuilderResult {
  plan?: CouncilPlan;
  choices?: boolean;
  voices?: string[];
  job?: BuildView;
  jobs?: BuildSummary[];
  character?: Character;
}
