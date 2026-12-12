// index.html gives the marketing page a short font list and everything else the
// full one, and leaves the full address here. Anything on the marketing page
// that turns out to need a designer face — an opened invitation, or a visitor
// moving on into the app — asks for it then.
declare global {
  interface Window { __ALL_FONTS__?: string }
}

export function loadAllFonts(): void {
  const href = window.__ALL_FONTS__;
  if (!href) return; // already on the page
  window.__ALL_FONTS__ = undefined;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}
