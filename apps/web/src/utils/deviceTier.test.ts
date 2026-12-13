import { describe, expect, it } from 'vitest';
import { isLite, type DeviceHints } from './deviceTier';

type Case = [DeviceHints, string];

describe('isLite — which phones are spared the decoration', () => {
  it.each<Case>([
    [{ deviceMemory: 2, hardwareConcurrency: 8 }, 'under 4 GB (Chrome rounds 3 GB down to 2)'],
    [{ deviceMemory: 1 }, '1 GB'],
    [{ hardwareConcurrency: 2, deviceMemory: 8 }, 'two cores'],
    [{ saveData: true, deviceMemory: 8 }, 'Save-Data, on any phone'],
    [{ effectiveType: '3g', deviceMemory: 8 }, 'a 3G connection'],
    [{ effectiveType: 'slow-2g' }, 'slow 2G'],
  ])('lite: %o (%s)', (hints) => {
    expect(isLite(hints)).toBe(true);
  });

  it.each<Case>([
    [{}, 'nothing reported — Safari, Firefox: an iPhone is not weak'],
    [{ deviceMemory: 4, hardwareConcurrency: 4, effectiveType: '4g' }, 'a mid-range phone'],
    [{ deviceMemory: 8, hardwareConcurrency: 8 }, 'a strong one'],
    [{ deviceMemory: 0, hardwareConcurrency: 0 }, 'zeros are "unknown", not "weak"'],
  ])('full: %o (%s)', (hints) => {
    expect(isLite(hints)).toBe(false);
  });
});
