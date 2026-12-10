import {
  ALTER_EGO_CLASSIC_PALETTE,
  alterEgoPalette,
  type AlterEgoPalette,
} from './alter-ego-design-model';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AlterEgoProfile } from './alter-ego-model';

// Bundle the existing official logo so images never depend on an external asset request.
const logo = readFileSync(join(__dirname, '../assets/livingwiki-card-logo.png')).toString('base64');
const brandedFooter = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="636" height="26" viewBox="0 0 636 26"><rect width="636" height="26" fill="#efd7a6"/><image x="113" y="1" width="126" height="24" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${logo}"/><path d="M245 5V21" stroke="#b59a65"/><text x="254" y="16" font-family="DejaVu Sans,sans-serif" font-size="11.5" fill="#76552a" textLength="268" lengthAdjust="spacingAndGlyphs">FICTIONAL CHARACTER · FOR ENTERTAINMENT</text></svg>`,
);
let footerImage: Promise<Buffer> | undefined;
export const ALTER_EGO_CARD_BRAND_VERSION = 1;

function recolorSvg(svg: Buffer, palette: AlterEgoPalette): Buffer {
  if (palette === ALTER_EGO_CLASSIC_PALETTE) return svg;
  const colors = new Map(
    Object.entries(ALTER_EGO_CLASSIC_PALETTE).map(([key, color]) => [
      color,
      palette[key as keyof AlterEgoPalette],
    ]),
  );
  return Buffer.from(
    svg.toString().replace(/#[a-f0-9]{6}/gi, (color) => colors.get(color.toLowerCase()) || color),
  );
}
export async function paletteForAlterEgoPortrait(portrait: Buffer): Promise<AlterEgoPalette> {
  const { dominant } = await sharp(portrait).stats();
  let rgb = [dominant.r, dominant.g, dominant.b];
  // Ignore near-black/white margins when choosing the artwork's actual color family.
  const pixels = await sharp(portrait)
    .resize(64, 64, { fit: 'inside' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const sums = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const pixel = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(...pixel),
      min = Math.min(...pixel);
    if (max > 60 && min < 225 && max - min > 12) {
      pixel.forEach((v, c) => (sums[c] += v));
      count++;
    }
  }
  if (count > 8) rgb = sums.map((value) => Math.round(value / count));
  const mix = (white: number) =>
    '#' +
    rgb
      .map((c) =>
        Math.round(c * (1 - white) + 255 * white)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const dark = (factor: number) =>
    '#' +
    rgb
      .map((c) =>
        Math.round(c * factor)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  return {
    paper: mix(0.91),
    border: dark(0.42),
    trim: mix(0.38),
    panel: dark(0.32),
    ink: dark(0.25),
    cream: '#ffffff',
    stats: dark(0.25),
    bar: mix(0.15),
    track: mix(0.5),
    muted: dark(0.42),
    mat: dark(0.18),
    divider: mix(0.36),
  };
}

/** Also refreshes existing private results, without another portrait generation. */
export async function brandAlterEgoCards(
  cards: { front: Buffer; back: Buffer },
  colors?: AlterEgoPalette,
): Promise<{
  front: Buffer;
  back: Buffer;
  combined: Buffer;
}> {
  const palette = alterEgoPalette(colors);
  const footer =
    palette === ALTER_EGO_CLASSIC_PALETTE
      ? await (footerImage ??= sharp(brandedFooter).ensureAlpha().raw().toBuffer())
      : await sharp(recolorSvg(brandedFooter, palette)).ensureAlpha().raw().toBuffer();
  const brandSide = async (input: Buffer) => {
    const { data, info } = await sharp(input)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width !== 720 || info.height !== 1000)
      throw new Error('Unexpected character card dimensions.');
    // Replace only the footer pixels, preserving portrait/text pixels and transparent edges exactly.
    for (let row = 0; row < 26; row++) {
      footer.copy(data, ((942 + row) * 720 + 42) * 4, row * 636 * 4, (row + 1) * 636 * 4);
    }
    return sharp(data, { raw: { width: 720, height: 1000, channels: 4 } })
      .png()
      .toBuffer();
  };
  const front = await brandSide(cards.front);
  const back = await brandSide(cards.back);
  const combined = await sharp({
    create: { width: 1488, height: 1048, channels: 3, background: palette.mat },
  })
    .composite([
      { input: front, left: 16, top: 24 },
      { input: back, left: 752, top: 24 },
    ])
    .png()
    .toBuffer();
  return { front, back, combined };
}
export const escapeEgoHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
function lines(
  text: string,
  max: number,
  x: number,
  y: number,
  size: number,
  color = '#182c32',
  maxLines = 5,
): string {
  const width = max * size * 0.62;
  const measure = (value: string, fontSize: number) =>
    Array.from(value).reduce(
      (sum, char) =>
        sum + (/[^\u0000-\u024f]/.test(char) ? 1 : /[MW@%]/.test(char) ? 0.95 : 0.62) * fontSize,
      0,
    );
  const wrap = (fontSize: number) => {
    const rows: string[] = [];
    let row = '';
    for (const word of text.split(/\s+/)) {
      if (row && measure(`${row} ${word}`, fontSize) > width) {
        rows.push(row);
        row = '';
      }
      // Long names and languages without spaces must also stay within the frame.
      for (const char of Array.from((row ? ' ' : '') + word)) {
        if (row && measure(row + char, fontSize) > width) {
          rows.push(row);
          row = '';
        }
        row += char;
      }
    }
    if (row) rows.push(row);
    return rows;
  };
  let fittedSize = size;
  let rows = wrap(fittedSize);
  while (rows.length > maxLines && fittedSize > 5) {
    fittedSize -= 0.5;
    rows = wrap(fittedSize);
  }
  return `<text x="${x}" y="${y}" font-family="DejaVu Serif,Georgia,serif" font-size="${fittedSize}" fill="${color}">${rows
    .map((r, i) => `<tspan x="${x}" dy="${i ? fittedSize * 1.3 : 0}">${escapeEgoHtml(r)}</tspan>`)
    .join('')}</text>`;
}
const base = (inside: string, palette: AlterEgoPalette) =>
  recolorSvg(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="720" height="1000" viewBox="0 0 720 1000"><rect width="720" height="1000" rx="34" fill="#efd7a6"/><rect x="14" y="14" width="692" height="972" rx="26" fill="none" stroke="#8c591f" stroke-width="10"/><rect x="30" y="30" width="660" height="940" rx="20" fill="none" stroke="#cfa348" stroke-width="4"/>${inside}</svg>`,
    ),
    palette,
  );
export async function renderAlterEgoCards(
  profile: AlterEgoProfile,
  portrait: Buffer,
  title: string,
  colors?: AlterEgoPalette,
): Promise<{
  front: Buffer;
  back: Buffer;
  combined: Buffer;
}> {
  const palette = alterEgoPalette(colors);
  const image = await sharp(portrait)
    .resize(636, 760, { fit: 'cover' })
    .jpeg({ quality: 88 })
    .toBuffer();
  const front = await sharp(
    base(
      `<image x="42" y="80" width="636" height="760" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${image.toString('base64')}"/><rect x="42" y="40" width="636" height="82" rx="12" fill="#541b22"/>${lines(title, 37, 66, 72, 23, '#f8e2ac', 2)}<rect x="42" y="796" width="636" height="140" rx="12" fill="#541b22"/>${lines(profile.name.toUpperCase(), 22, 68, 842, 43, '#f8e2ac', 1)}${lines(`“${profile.nickname}”`, 33, 68, 886, 27, '#f8e2ac', 2)}`,
      palette,
    ),
  )
    .png()
    .toBuffer();
  const small = await sharp(image).resize(150, 150, { fit: 'cover' }).grayscale().jpeg().toBuffer();
  const stats = profile.traits
    .map(
      (t, i) =>
        `<text x="69" y="${438 + i * 58}" font-family="DejaVu Sans,sans-serif" font-size="${Math.min(21, 270 / Math.max(1, t.label.length * 0.68))}" fill="#f8e2ac">${escapeEgoHtml(t.label)}</text><rect x="355" y="${419 + i * 58}" width="220" height="23" rx="3" fill="#8c8067"/><rect x="355" y="${419 + i * 58}" width="${2.2 * t.value}" height="23" rx="3" fill="#a34232"/><text x="596" y="${440 + i * 58}" font-family="DejaVu Sans,sans-serif" font-size="27" fill="#f8e2ac">${t.value}</text>`,
    )
    .join('');
  const back = await sharp(
    base(
      `<image x="56" y="54" width="150" height="150" xlink:href="data:image/jpeg;base64,${small.toString('base64')}"/>${lines(profile.name.toUpperCase(), 20, 230, 91, 35, '#182c32', 1)}${lines(profile.nickname, 25, 230, 134, 25, '#541b22', 2)}${lines(profile.role, 38, 58, 247, 25, '#541b22', 1)}${lines(profile.description, 46, 58, 286, 21, '#182c32', 4)}<rect x="48" y="398" width="624" height="367" rx="12" fill="#182c32"/>${stats}<text x="60" y="793" font-family="DejaVu Sans,sans-serif" font-size="15" fill="#76552a">PLAYFUL STORY STATS — NOT A PERSONALITY ASSESSMENT</text><text x="60" y="814" font-family="DejaVu Serif,Georgia,serif" font-size="20" fill="#541b22">SIGNATURE MOVES</text>${profile.moves
        .slice(0, 4)
        .map((m, i) =>
          lines(
            `✓ ${m}`,
            m.length > 46 ? 73 : 51,
            60,
            838 + i * 28,
            m.length > 46 ? 12 : 17,
            '#541b22',
            2,
          ),
        )
        .join('')}`,
      palette,
    ),
  )
    .png()
    .toBuffer();
  return brandAlterEgoCards({ front, back }, palette);
}
export function alterEgoEmail(
  profile: AlterEgoProfile,
  hostName: string,
  hostImage: string,
  url: string,
  removalUrl = '',
): {
  subject: string;
  html: string;
  text: string;
} {
  const e = escapeEgoHtml;
  return {
    subject: `${profile.name}, meet ${profile.nickname} — your Alter Ego Card`,
    text: `${hostName} introduces ${profile.name} “${profile.nickname}”.\n${profile.description}\n\nOpen your private, flippable card (available for 7 days): ${url}\nBoth sides are also attached.${removalUrl ? `\nYour finished souvenir is added to the board. Remove it at any time: ${removalUrl}\n` : ''} Fictional entertainment; these are playful story stats, not a personality assessment.`,
    html: `<!doctype html><html><body style="margin:0;background:#f6eddc;font-family:Georgia,serif;color:#182c32"><table role="presentation" width="100%"><tr><td align="center" style="padding:28px"><table role="presentation" style="max-width:760px;width:100%"><tr><td><p>LIVINGWIKI · ALTER EGO CARD</p>${hostImage ? `<img src="${e(hostImage)}" width="72" height="72" alt="${e(hostName)}" style="border-radius:50%;object-fit:cover"/>` : ''}<h1>${e(profile.name)} “${e(profile.nickname)}”</h1><p>${e(hostName)} introduces your fictional character.</p><p>${e(profile.description)}</p><img src="cid:alter-ego-frame" width="740" style="display:block;width:100%;max-width:740px;height:auto" alt="Front and back of your personalized character card"/><p><a href="${e(url)}" style="display:inline-block;padding:14px 22px;background:#541b22;color:#fff3d9;border-radius:10px">Open &amp; flip your private card</a></p><p>Both sides are attached for you to keep. Your private web result expires after 7 days.</p>${removalUrl ? `<p>Your finished souvenir is added to the board. <a href="${e(removalUrl)}">Remove my board card</a> at any time, including after the private result expires.</p>` : ''}<small>AI-created fictional entertainment. The story stats are not a personality assessment. Your uploaded photo is deleted from LivingWiki after processing.</small></td></tr></table></td></tr></table></body></html>`,
  };
}
