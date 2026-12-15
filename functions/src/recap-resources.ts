/** Never fetch a URL supplied by a conversation or turn an invented URL into a source. */
export const escapeEmail = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function publicLink(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/i.test(url.hostname) ||
      /\.(?:localhost|local|internal|invalid|lan|home|onion)$/i.test(url.hostname) ||
      /(?:^|\.)xn--/i.test(url.hostname) ||
      /(?:mastermind-review|interview-recap|\/alter-ego\/|\/sponsor-click\/|\/reset-password|[?&#](?:k|code|key|access_token|token|auth|sig|password|session|signature|x-goog-\w+|x-amz-\w+)=)/i.test(
        decodeURIComponent(url.href),
      )
    )
      return;
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_|gclid|fbclid)/i.test(key)) url.searchParams.delete(key);
    if (url.href.length <= 500) return url;
  } catch {
    /* malformed address */
  }
  return undefined;
}

// Keep full URLs together, including their query string. Spoken domains use a
// small suffix list so a filename or an ordinary sentence is not a web link.
const pattern =
  /(?<![\w@./:-])(?:https?:\/\/[^\s<>"“”‘’]+|(?:[a-z0-9-]+\.)+(?:com|net|org|gov|edu|io|ai|app|co|uk|ca|de|fr|dev|museum|us|info)(?![\w-]|\.[a-z0-9])(?:[/?#][^\s<>"“”‘’]*)?)(?!\w)/gi;
function matches(text: string) {
  return Array.from(text.matchAll(pattern), (m) => {
    let raw = m[0].replace(/[.,;:!?'’\]}]+$/, '');
    while (raw.endsWith(')') && raw.split(')').length > raw.split('(').length)
      raw = raw.slice(0, -1);
    return { raw, index: m.index!, url: publicLink(raw) };
  }).filter((m) => m.url);
}

export function linkedRecapText(text: string) {
  let html = '',
    cursor = 0;
  for (const { raw, index, url } of matches(text).slice(0, 12)) {
    html +=
      escapeEmail(text.slice(cursor, index)) +
      '<a rel="noreferrer noopener" href="' +
      escapeEmail(url!.href) +
      '" style="color:#116344;text-decoration:underline;word-break:break-all">' +
      escapeEmail(raw) +
      '</a>';
    cursor = index + raw.length;
  }
  return html + escapeEmail(text.slice(cursor));
}

export function recapResources(
  text: string,
  names: string[] = [],
  copy: (s: string) => string = (s) => s,
) {
  const urls = new Map<string, URL>();
  for (const m of matches(
    text.replace(/\b([a-z0-9-]{2,50}) dot (com|net|org|edu|gov|io|ai)\b/gi, '$1.$2'),
  )) {
    urls.set(m.url!.href, m.url!);
    if (urls.size === 8) break;
  }
  const rows = [...urls.values()].map((url) => ({
    label: url.hostname.replace(/^www\./, ''),
    detail: (url.pathname === '/' ? '' : url.pathname) + url.search + url.hash,
    href: url.href,
  }));
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.size >= 4) break;
    if (
      typeof name !== 'string' ||
      !/^[\p{L}\d][\p{L}\p{M} \d&'’.,:–-]{2,84}$/u.test(name) ||
      !text.includes(name) ||
      /\.\w|\d{6}/.test(name) ||
      seen.has(name.toLowerCase())
    )
      continue;
    seen.add(name.toLowerCase());
    rows.push({
      label: name,
      detail: copy('Search the web'),
      href: 'https://www.google.com/search?q=' + encodeURIComponent(name),
    });
  }
  if (!rows.length) return { html: '', text: '' };
  const heading = copy('From your conversation');
  const e = escapeEmail;
  return {
    html:
      '<section style="margin:24px 0"><h2 style="margin:0 0 12px;color:#173f34;font:normal 24px/1.3 Georgia,serif">' +
      e(heading) +
      '</h2>' +
      rows
        .map(
          (r) =>
            '<a href="' +
            e(r.href) +
            '" rel="noreferrer noopener" style="display:block;padding:13px 15px;border:1px solid #d7e4db;border-radius:10px;margin-bottom:7px;color:#116344;text-decoration:none;font:bold 15px/1.45 Arial,sans-serif;overflow-wrap:anywhere">' +
            e(r.label) +
            ' &#8599;' +
            (r.detail
              ? '<span style="display:block;color:#526b62;font:13px/1.6 Arial,sans-serif;word-break:break-word">' +
                e(r.detail.slice(0, 82)) +
                (r.detail.length > 82 ? '…' : '') +
                '</span>'
              : '') +
            '</a>',
        )
        .join('') +
      '</section>',
    text: '\n' + heading + '\n' + rows.map((r) => r.label + ' — ' + r.href).join('\n') + '\n',
  };
}
