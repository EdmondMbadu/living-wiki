export type AlterEgoDesignReference = { boardId: string; id: string };
export type AlterEgoDesign = {
  mode: 'default' | 'custom';
  frame: 'classic' | 'match';
  reference?: AlterEgoDesignReference;
};
export function alterEgoDesign(value: unknown): AlterEgoDesign | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, any>;
  if (!['default', 'custom'].includes(d['mode']) || !['classic', 'match'].includes(d['frame']))
    return null;
  if (d['mode'] === 'default') return { mode: 'default', frame: 'classic' };
  if (
    d['reference'] &&
    (!/^[A-Za-z0-9_-]{1,180}$/.test(d['reference'].boardId || '') ||
      !/^[a-f0-9]{64}$/.test(d['reference'].id || ''))
  )
    return null;
  return {
    mode: 'custom',
    frame: d['frame'],
    ...(d['reference']
      ? { reference: { boardId: d['reference'].boardId, id: d['reference'].id } }
      : {}),
  };
}
export type AlterEgoPalette = {
  paper: string;
  border: string;
  trim: string;
  panel: string;
  ink: string;
  cream: string;
  stats: string;
  bar: string;
  track: string;
  muted: string;
  mat: string;
  divider: string;
};
export const ALTER_EGO_CLASSIC_PALETTE: AlterEgoPalette = {
  paper: '#efd7a6',
  border: '#8c591f',
  trim: '#cfa348',
  panel: '#541b22',
  ink: '#182c32',
  cream: '#f8e2ac',
  stats: '#182c32',
  bar: '#a34232',
  track: '#8c8067',
  muted: '#76552a',
  mat: '#38271c',
  divider: '#b59a65',
};
export function alterEgoPalette(value: unknown): AlterEgoPalette {
  if (!value || typeof value !== 'object') return ALTER_EGO_CLASSIC_PALETTE;
  const d = value as Record<string, unknown>;
  return Object.keys(ALTER_EGO_CLASSIC_PALETTE).every(
    (key) => typeof d[key] === 'string' && /^#[a-f0-9]{6}$/i.test(String(d[key])),
  )
    ? (Object.fromEntries(
        Object.keys(ALTER_EGO_CLASSIC_PALETTE).map((key) => [key, d[key]]),
      ) as AlterEgoPalette)
    : ALTER_EGO_CLASSIC_PALETTE;
}
