import { describe, expect, it } from 'vitest';
import { THUMB_WIDTHS, thumbProps, thumbUrl } from './photoUrl';
import { THUMB_WIDTHS as API_WIDTHS } from '../../../api/src/middleware/imageThumbs';

describe('photo thumbnails', () => {
  it('asks only for widths the server will make', () => {
    expect([...THUMB_WIDTHS]).toEqual([...API_WIDTHS]);
    expect(thumbUrl('/uploads/menu/a.jpg', 200)).toMatch(/\/uploads\/menu\/a\.jpg\?w=320$/);
    expect(thumbUrl('/uploads/menu/a.jpg', 9000)).toMatch(/\?w=1600$/);
  });

  it('leaves what it cannot resize alone', () => {
    expect(thumbUrl('/uploads/menu/a.heic', 200)).toMatch(/a\.heic$/);
    expect(thumbUrl('https://elsewhere.example/a.jpg', 200)).toBe('https://elsewhere.example/a.jpg');
    expect(thumbUrl(null, 200)).toBeUndefined();
  });

  it('loads lazily unless told otherwise, with a 2x candidate', () => {
    const props = thumbProps('/uploads/menu/a.jpg', 160);
    expect(props.loading).toBe('lazy');
    expect(props.srcSet).toMatch(/\?w=160 1x, .*\?w=320 2x$/);
    expect(thumbProps('/uploads/menu/a.jpg', 160, true).loading).toBe('eager');
  });
});
