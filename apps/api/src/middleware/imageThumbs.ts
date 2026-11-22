import { promises as fs } from 'fs';
import path from 'path';
import sharp from 'sharp';
import type { NextFunction, Request, Response } from 'express';

/**
 * `/uploads/x.jpg?w=320`: the same photo, resized to WebP.
 *
 * Restaurants upload straight from a phone, so a dish card 200px wide was
 * downloading and decoding a 12-megapixel original — the whole of why the menu
 * pages lag. Done at serve time for the reason `heicUploads` gives: a photo URL
 * is stored in a dozen columns and JSON blobs, and this rewrites none of them.
 *
 * - **Only these widths.** An open `w` would let anybody fill the disk with one
 *   copy per integer.
 * - **The original must still exist**, checked on every request, so deleting a
 *   photo also stops its thumbnails being served.
 * - **Anything that goes wrong falls through** to the original: a slower photo,
 *   never a broken one.
 * - **Two encodes at a time**, one per file: a menu page asks for everything at
 *   once, and this process also answers the kiosk.
 * - The cache is a dot-directory so `PhotoService.listPhotos` never lists it.
 */
export const THUMB_WIDTHS = [160, 320, 640, 1024, 1600] as const;

const CACHE_DIR = '.thumb-cache';
const RESIZABLE = /\.(jpe?g|png|webp|avif)$/i;
const MAX_ENCODES = 2;

const inFlight = new Map<string, Promise<Buffer>>();
const waiting: (() => void)[] = [];
let running = 0;

async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_ENCODES) await new Promise<void>((go) => waiting.push(go));
  else running += 1;
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

export function thumbWidth(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const width = Number(raw);
  return (THUMB_WIDTHS as readonly number[]).includes(width) ? width : null;
}

export function thumbPath(absolute: string, width: number): string {
  return path.join(path.dirname(absolute), CACHE_DIR, `${path.basename(absolute)}.${width}.webp`);
}

const encode = (absolute: string, width: number) => limited(() =>
  sharp(absolute, { failOn: 'error' })
    .rotate() // Phone photos carry their orientation in EXIF, which is dropped here.
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 74, effort: 4 })
    .toBuffer());

async function writeCache(target: string, data: Buffer): Promise<void> {
  const temp = `${target}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(temp, data);
    await fs.rename(temp, target);
  } catch {
    await fs.rm(temp, { force: true }).catch(() => undefined);
  }
}

export function imageThumbs(uploadsDir: string) {
  const root = path.resolve(uploadsDir);

  return async function serveThumb(request: Request, response: Response, next: NextFunction): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'HEAD') { next(); return; }
    const width = thumbWidth(request.query.w);
    if (width === null) { next(); return; }

    let relative: string;
    try { relative = decodeURIComponent(request.path); } catch { next(); return; }
    if (!RESIZABLE.test(relative) || relative.includes('\0')) { next(); return; }

    // This opens files by its own path, so it makes the static server's check.
    const absolute = path.resolve(root, `.${path.posix.normalize(relative)}`);
    if (!absolute.startsWith(root + path.sep)) { next(); return; }
    if (absolute.split(path.sep).some((part) => part === CACHE_DIR)) { next(); return; }

    try {
      const source = await fs.stat(absolute);
      if (!source.isFile()) { next(); return; }

      const target = thumbPath(absolute, width);
      const cached = await fs.stat(target).catch(() => null);
      if (cached && cached.mtimeMs >= source.mtimeMs) {
        send(response, await fs.readFile(target));
        return;
      }

      const key = `${absolute}|${width}`;
      let pending = inFlight.get(key);
      if (!pending) {
        pending = encode(absolute, width).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
        void pending.then((data) => writeCache(target, data)).catch(() => undefined);
      }
      send(response, await pending);
    } catch {
      next();
    }
  };
}

function send(response: Response, data: Buffer): void {
  response.setHeader('Content-Type', 'image/webp');
  response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  response.send(data);
}
