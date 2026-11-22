import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { imageThumbs, thumbWidth } from './imageThumbs.js';

const dir = mkdtempSync(join(tmpdir(), 'thumbs-'));
const call = async (path: string, w?: string) => {
  const sent: { body?: Buffer; type?: string } = {};
  const res = {
    setHeader: (k: string, v: string) => { if (k === 'Content-Type') sent.type = v; },
    send: (b: Buffer) => { sent.body = b; },
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  await imageThumbs(dir)({ method: 'GET', path, query: w ? { w } : {} } as unknown as Request, res, next);
  return { ...sent, next: next as unknown as ReturnType<typeof vi.fn> };
};

beforeAll(async () => {
  await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#2a7' } }).jpeg().toFile(join(dir, 'a.jpg'));
  writeFileSync(join(dir, 'broken.jpg'), 'not an image');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('photo thumbnails', () => {
  it('accepts only the listed widths', () => {
    expect(thumbWidth('320')).toBe(320);
    for (const bad of ['321', '0', '320px', '-320', undefined, ['320']]) expect(thumbWidth(bad)).toBeNull();
  });

  it('resizes to WebP and keeps the cache out of the photo folder listing', async () => {
    const out = await call('/a.jpg', '320');
    expect(out.type).toBe('image/webp');
    const meta = await sharp(out.body!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 320, 160]);
    await vi.waitFor(() => expect(readdirSync(join(dir, '.thumb-cache'))).toContain('a.jpg.320.webp'));
    expect(readdirSync(dir).filter((f) => f.endsWith('.webp'))).toEqual([]);
  });

  it('falls through to the original for anything it cannot serve', async () => {
    for (const [path, w] of [['/a.jpg', undefined], ['/a.jpg', '333'], ['/broken.jpg', '320'], ['/missing.jpg', '320'], ['/../../etc/x.jpg', '320'], ['/.thumb-cache/a.jpg.320.webp', '320']] as const) {
      const out = await call(path, w);
      expect(out.next).toHaveBeenCalled();
      expect(out.body).toBeUndefined();
    }
  });
});
