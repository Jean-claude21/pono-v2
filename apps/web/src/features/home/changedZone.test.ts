import { describe, expect, it } from 'vitest';
import { cellMeans, zonesBetween } from './changedZone';
import pictures from './fixtures/release-pictures.json';

// 094: the real release of 8 December, « Atelier Lumière » → « Maison Lumière », at 64 × 40.
const means = (k: keyof typeof pictures) => {
  const p = pictures[k];
  return cellMeans(new Uint8ClampedArray(Buffer.from(p.rgba, 'base64')), p.w, p.h);
};

describe('the zones that changed (094)', () => {
  it('finds the new name at the top and the new figures at the bottom, apart', () => {
    const zones = zonesBetween(means('before'), means('after'));
    expect(zones.map((z) => z.band)).toEqual(expect.arrayContaining(['top', 'bottom']));
    expect(zones.every((z) => z.h < 0.5)).toBe(true);
  });

  it('ignores the hosting badge a preview build lacks, and finds nothing in a picture against itself', () => {
    expect(zonesBetween(means('same'), means('same2'))).toEqual([]);
    expect(zonesBetween(means('after'), means('after'))).toEqual([]);
  });
});
