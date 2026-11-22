/**
 * Resolves a photo URL stored as a relative path (e.g. /uploads/menu/foo.jpg)
 * to an absolute URL pointing at the API server.
 *
 * The API base URL is taken from VITE_API_URL (e.g. http://localhost:4000/api),
 * so we strip the "/api" suffix to get the server origin.
 */
export function getPhotoUrl(photoUrl: string | undefined | null): string | undefined {
  if (!photoUrl) return undefined;
  // Already absolute — return as-is
  if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) return photoUrl;

  const apiBase = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000/api';
  // Strip trailing "/api" segment to get the server root
  const serverOrigin = apiBase.replace(/\/api\/?$/, '');
  return `${serverOrigin}${photoUrl}`;
}

/** Mirrors THUMB_WIDTHS in the API's middleware/imageThumbs.ts. */
export const THUMB_WIDTHS = [160, 320, 640, 1024, 1600] as const;
const RESIZABLE = /\/uploads\/[^?#]+\.(jpe?g|png|webp|avif)$/i;

/** A stored photo at (at least) this many pixels wide; other files are left as they are. */
export function thumbUrl(photoUrl: string | undefined | null, width: number): string | undefined {
  const url = getPhotoUrl(photoUrl);
  if (!url || !RESIZABLE.test(url)) return url;
  const fit = THUMB_WIDTHS.find((w) => w >= width) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1];
  return `${url}?w=${fit}`;
}

/**
 * Everything an <img> needs to load the right size late: spread it onto the
 * tag with the width the photo is DRAWN at, in CSS pixels. The 2x candidate is
 * for high-density tablets. Pass `eager` for the one photo a screen opens on.
 */
export function thumbProps(photoUrl: string | undefined | null, drawnWidth: number, eager = false) {
  const src = thumbUrl(photoUrl, drawnWidth);
  const retina = thumbUrl(photoUrl, drawnWidth * 2);
  return {
    src,
    srcSet: src && retina && retina !== src ? `${src} 1x, ${retina} 2x` : undefined,
    loading: eager ? ('eager' as const) : ('lazy' as const),
    decoding: 'async' as const,
  };
}
