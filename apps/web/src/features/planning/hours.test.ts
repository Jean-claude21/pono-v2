import { describe, expect, it } from 'vitest';
import type { WindowLite } from './days';
import { hoursOf, nextOpening, weekHours } from './hours';

const night: WindowLite = {
  id: 'n',
  name: 'Nuit',
  kind: 'night',
  days: [1, 2, 3, 4, 5],
  startHour: 23,
  endHour: 7,
  startsAt: null,
  endsAt: null,
  enabled: true,
};
const weekend: WindowLite = {
  ...night,
  id: 'w',
  name: 'Week-end',
  kind: 'weekend',
  days: [0, 6],
  startHour: 9,
  endHour: 19,
};

describe('windows by the hour (098)', () => {
  it('spans a night past midnight, and a day window within it', () => {
    expect(hoursOf(night)).toEqual([23, 0, 1, 2, 3, 4, 5, 6]);
    expect(hoursOf(weekend)).toHaveLength(10);
    expect(hoursOf({ startHour: 0, endHour: 0 })).toHaveLength(24);
  });

  it('draws 0 h to 23 h, a night on the calendar days it covers (099)', () => {
    const { rows, cells } = weekHours('2026-12-07', [night, weekend], 'UTC');
    expect(rows).toEqual(Array.from({ length: 24 }, (_, h) => h));
    // Monday 23 h opens the night; Tuesday 0 h to 6 h ends it, named again at the top.
    expect(cells.get('2026-12-07@23')).toMatchObject({ first: true });
    expect(cells.get('2026-12-08@0')).toMatchObject({ first: true });
    expect(cells.get('2026-12-08@3')).toMatchObject({ first: false });
    expect(cells.has('2026-12-08@7')).toBe(false);
    // Monday 0 h: no night opened on Sunday (weekdays only).
    expect(cells.has('2026-12-07@0')).toBe(false);
    // Saturday 0 h to 6 h: the night of Friday; then the weekend from 9 h.
    expect(cells.get('2026-12-12@3')?.window.id).toBe('n');
    expect(cells.get('2026-12-12@9')).toMatchObject({ first: true });
    expect(cells.get('2026-12-12@9')?.window.id).toBe('w');
    expect(cells.has('2026-12-12@23')).toBe(false);
  });

  it('finds the next opening, or the open window now', () => {
    const tuesdayNoon = new Date('2026-12-08T12:00:00Z');
    const next = nextOpening([night], 'UTC', tuesdayNoon);
    expect(next?.at.toISOString()).toBe('2026-12-08T23:00:00.000Z');
    expect(next?.open).toBe(false);
    // Saturday 3 h: the night that opened on Friday is still open.
    const saturday = nextOpening([night], 'UTC', new Date('2026-12-12T03:30:00Z'));
    expect(saturday?.open).toBe(true);
    // Sunday 3 h: no night opened on Saturday; the next one is Monday 23 h.
    expect(nextOpening([night], 'UTC', new Date('2026-12-13T03:30:00Z'))?.at.toISOString()).toBe(
      '2026-12-14T23:00:00.000Z',
    );
    expect(nextOpening([{ ...night, enabled: false }], 'UTC')).toBeNull();
  });
});
