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
  updated: number;
  revision: number;
}
export interface BuilderResult {
  plan?: CouncilPlan;
  choices?: boolean;
  voices?: string[];
  job?: BuildView;
  jobs?: { id: string; state: BuildView['state']; title: string; count: number; ready: number }[];
  character?: Character;
}
