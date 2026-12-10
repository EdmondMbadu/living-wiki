import { onRequest } from 'firebase-functions/v2/https';
import sharp from 'sharp';
import { db, storage } from './firebase';
import { escapeEgoHtml } from './alter-ego-render';
const origin = 'https://www.livingwiki.com';
const bucket = () =>
  storage.bucket(process.env.STORAGE_BUCKET || 'living-atlas-7622a.firebasestorage.app');
const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(v);
export async function publicAlterEgoCard(publicationId: unknown) {
  if (!validId(publicationId)) return null;
  const job = (await db.doc(`alter_ego_publications/${publicationId}`).get()).data();
  if (!job || job.status !== 'published' || !validId(job.boardId)) return null;
  const [board, card] = await db.getAll(
    db.doc(`boards/${job.boardId}`),
    db.doc(`boards/${job.boardId}/alter_ego_cards/${publicationId}`),
  );
  const b = board.data();
  if (
    !card.exists ||
    !b ||
    b.teamDraft ||
    b.team_draft ||
    b.team_status === 'archived' ||
    !['public', 'unlisted'].includes(b.visibility)
  )
    return null;
  return { boardId: job.boardId as string, card: card.data()!, publicationId };
}
export async function publicAlterEgoShareUrl(publicationId: unknown): Promise<string> {
  return (await publicAlterEgoCard(publicationId))
    ? `${origin}/share/alter-ego/${publicationId}`
    : '';
}
export function alterEgoShareHtml(
  value: NonNullable<Awaited<ReturnType<typeof publicAlterEgoCard>>>,
): string {
  const e = escapeEgoHtml,
    p = value.card.profile;
  const title = `${p.name} — ${p.nickname}`,
    url = `${origin}/share/alter-ego/${value.publicationId}`;
  const boardUrl = `${origin}/boards/${value.boardId}?generated=${value.publicationId}`;
  const description = String(p.description || 'Discover your fictional Alter Ego with LivingWiki.');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} | LivingWiki</title><meta name="description" content="${e(description)}"><link rel="canonical" href="${url}"><meta property="og:type" content="website"><meta property="og:site_name" content="LivingWiki"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${url}/preview.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Front and back of ${e(p.name)}'s fictional character card"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(title)}"><meta name="twitter:description" content="${e(description)}"><meta name="twitter:image" content="${url}/preview.jpg"><style>body{margin:0;background:#f5f0e7;color:#193b2d;font:17px system-ui,sans-serif}main{max-width:1050px;margin:auto;padding:32px 20px;text-align:center}h1{font-family:Georgia,serif;font-size:clamp(28px,5vw,48px)}.sides{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:24px 0}.sides img{display:block;width:100%;height:auto;border-radius:20px}a{color:#216040}.open{display:inline-block;background:#216040;color:white;padding:15px 24px;border-radius:30px;text-decoration:none}small{display:block;margin-top:24px}@media(max-width:600px){.sides{grid-template-columns:1fr}}a:focus-visible{outline:3px solid #8f692c;outline-offset:4px}</style></head><body><main><a href="${origin}">LivingWiki</a><p>YOUR FICTIONAL ALTER EGO</p><h1>${e(title)}</h1><p>${e(description)}</p><a class="open" href="${boardUrl}">Open &amp; flip this card</a><div class="sides"><a href="${boardUrl}"><img src="${url}/front.png" alt="Character card front"></a><a href="${boardUrl}"><img src="${url}/back.png" alt="Character card back"></a></div><small>AI-created fictional entertainment. Story stats are not a personality assessment.</small></main></body></html>`;
}
export const alterEgoShare = onRequest(
  { region: 'us-central1', memory: '512MiB', timeoutSeconds: 60, maxInstances: 10 },
  async (req, res) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    });
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.set('Allow', 'GET, HEAD').status(405).send('Method not allowed');
      return;
    }
    const match =
      /^\/share\/alter-ego\/([A-Za-z0-9_-]{1,180})(?:\/(preview\.jpg|front\.png|back\.png))?\/?$/.exec(
        req.path,
      );
    const value = match ? await publicAlterEgoCard(match[1]) : null;
    if (!value) {
      res.status(404).type('text').send('This character card is unavailable.');
      return;
    }
    try {
      if (match![2]) {
        const prefix = `alter-ego-board/${value.boardId}/${value.publicationId}/`;
        let bytes: Buffer;
        if (match![2] === 'preview.jpg') {
          const sides = await Promise.all(
            ['front', 'back'].map(async (side) =>
              sharp((await bucket().file(`${prefix}${side}-preview.jpg`).download())[0])
                .resize(432, 600, { fit: 'contain', background: '#f5f0e7' })
                .jpeg()
                .toBuffer(),
            ),
          );
          bytes = await sharp({
            create: { width: 1200, height: 630, channels: 3, background: '#f5f0e7' },
          })
            .composite([
              { input: sides[0], left: 156, top: 15 },
              { input: sides[1], left: 612, top: 15 },
            ])
            .jpeg({ quality: 88 })
            .toBuffer();
        } else bytes = (await bucket().file(`${prefix}${match![2]}`).download())[0];
        if (!(await publicAlterEgoCard(value.publicationId))) {
          res.status(404).type('text').send('This character card is unavailable.');
          return;
        }
        res.type(match![2] === 'preview.jpg' ? 'image/jpeg' : 'image/png').send(bytes);
      } else {
        res.set(
          'Content-Security-Policy',
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        );
        res.type('html').send(alterEgoShareHtml(value));
      }
    } catch {
      res
        .status(503)
        .type('text')
        .send('This character card is temporarily unavailable. Please try again.');
    }
  },
);
