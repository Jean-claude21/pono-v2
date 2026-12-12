import { describe, expect, it } from 'vitest';
import { loopReads, planTools } from '../src/features/handover/index.js';
import { catalogLoops } from '../src/features/loops/definitions.js';

const loops = catalogLoops();
const ids = (t: { feeds: { id: string }[] }) => t.feeds.map((f) => f.id).sort();

describe('the plan drawn from the tools the loops really read (128)', () => {
  it('names the linked tool of each kind a loop reads, the declared tool, else the kind alone', () => {
    const reads = loopReads(loops, [
      { provider: 'umami', kind: 'analytics' },
      { provider: 'netlify', kind: 'hosting' },
    ]);
    const tools = planTools([], reads, new Set(['umami', 'netlify']));
    const umami = tools.find((t) => t.provider === 'umami')!;
    expect(umami).toMatchObject({ usage: 'analytics', linked: true });
    expect(ids(umami)).toContain('visits_drop');
    // A declared tool (124) is named by its measures, linked or not.
    const pagespeed = tools.find((t) => t.provider === 'pagespeed')!;
    expect(pagespeed.linked).toBe(false);
    expect(ids(pagespeed)).toEqual(['accessibility_low', 'site_slow']);
    // No sales tool linked: the kind stands alone, to link.
    expect(tools.find((t) => t.provider === null && t.usage === 'sales')).toBeTruthy();
    // The hosting and Pono's own records are steps of the path, not tools here.
    expect(tools.some((t) => t.usage === 'hosting' || t.usage === 'pono')).toBe(false);
  });

  it('keeps the tools in force and adds what they feed', () => {
    const reads = loopReads(loops, [{ provider: 'github', kind: 'code' }]);
    const tools = planTools(
      [
        { usage: 'tasks', label: null, provider: 'github', linked: true },
        { usage: 'mail', label: null, provider: 'resend', linked: false },
      ],
      reads,
      new Set(['github']),
    );
    expect(tools[0]).toMatchObject({ usage: 'tasks', provider: 'github' });
    expect(tools[1]).toMatchObject({ usage: 'mail', provider: 'resend', feeds: [] });
    expect(new Set(tools.map((t) => `${t.provider ?? ''}:${t.usage}`)).size).toBe(tools.length);
  });

  it('counts a loop the person wrote on a declared measure as fed by its tool', () => {
    const own = { ...loops.find((l) => l.id === 'site_slow')!, id: 'mine', builtin: false };
    const tools = planTools([], loopReads([own], []), new Set());
    expect(tools).toEqual([
      expect.objectContaining({ provider: 'pagespeed', feeds: [{ id: 'mine', name: own.name }] }),
    ]);
  });
});
