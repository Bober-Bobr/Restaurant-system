// ── An invitation's fonts must not hold up its first screen ─────────────────
// A plain `<link rel=stylesheet>` to Google Fonts blocks the first paint AND
// every script below it until Google answers. On mobile data that is a blank
// cover for seconds — measured on Zermatt, a 3 s font delay was a 3.2 s empty
// screen. Zermatt, Golden Key and Burgundy Roses were written the other way;
// the rest still blocked, and so did the look's own font links (`__lkFonts`,
// `__lkFaces`) and Celestial's `@import`.
//
// Fixed once, on the document as it is handed to the frame, rather than in
// fourteen templates: a font stylesheet is loaded as `media="print"` (which
// does not block) and switched on when it arrives. The text is drawn in the
// fallback face meanwhile and swaps — every link already asks `display=swap`.
// An `@import` cannot be made lazy where it stands, so it is lifted out of its
// <style> into such a link.
//
// Only Google Fonts stylesheets, and only those without a `media` of their own:
// a template that chose its loading is left alone.

const FONT_LINK = /<link\b[^>]*\bhref=(["'])https:\/\/fonts\.googleapis\.com\/css[^"']*\1[^>]*>/gi;
const FONT_IMPORT = /@import\s+url\(\s*(["']?)(https:\/\/fonts\.googleapis\.com\/css[^"')]*)\1\s*\)\s*;?/gi;
const LAZY = ` media="print" onload="this.media='all'"`;

export function unblockFonts(html: string): string {
  const lifted: string[] = [];
  let out = html.replace(FONT_IMPORT, (_m, _q, href: string) => {
    lifted.push(href);
    return '';
  });
  out = out.replace(FONT_LINK, (tag) => {
    if (!/\brel=(["'])stylesheet\1/i.test(tag) || /\bmedia=/i.test(tag)) return tag;
    return tag.replace(/\s*\/?>$/, (end) => `${LAZY}${end.includes('/') ? ' />' : '>'}`);
  });
  if (lifted.length) {
    const links = lifted.map((href) => `<link rel="stylesheet" href="${href.replace(/"/g, '&quot;')}"${LAZY}>`).join('');
    out = out.includes('</head>') ? out.replace('</head>', () => `${links}</head>`) : links + out;
  }
  return out;
}
