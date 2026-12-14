import type { Actor } from '../../platform/context.js';
import { withOrganization, type Client, type Pool } from '../../platform/db.js';
import { record } from '../journal/index.js';
import type { DesignFinding, PageFacts } from '../devloop/shot.js';

/**
 * 144: quality is checked like safety. A real test on production showed the assistant skipping
 * every « read the skill » step (nothing checked them) and shipping a plain site: one narrow column,
 * no image, nothing to trust. The essentials now sit in Pono's own answers, the skills read are
 * recorded, and the review measures what a visitor sees first.
 */

/** What a site must do, said in every answer that leads to a visible change (from design-direction). */
export const DESIGN_ESSENTIALS: readonly string[] = [
  'First screen: the brand, one headline, one sentence, one main action, and one real image of the subject.',
  "Images: the person's own photos first (ask for them); otherwise a free photo library whose licence allows commercial use, credited in public/images/CREDITS.md; never an image showing a place, product or person that does not exist as if it did.",
  'Use the width: on a computer the content spans the page (image beside text, sections side by side), not one narrow column with half the screen empty.',
  'A visual world taken from the audience and the subject: a display face with character, a palette from the trade, one memorable idea, everything else quiet.',
  'Trust: what makes a visitor act (where, when, how to reach, what it costs) is visible without scrolling far; only true facts, never invented reviews or figures.',
  'Then review_design on desktop and phone, and fix every quality finding before proposing the first release.',
];

/** The skills a visible change needs read first (144). */
export const DESIGN_SKILLS = ['design-direction', 'impeccable'] as const;

/** 144: an assistant read a skill: kept a day, so Pono can remind what is still unread. */
export async function recordSkillRead(pool: Pool, actor: Actor, name: string): Promise<void> {
  if (!(DESIGN_SKILLS as readonly string[]).includes(name)) return;
  await withOrganization(pool, actor.organizationId, (client) =>
    record(client, {
      organizationId: actor.organizationId,
      action: 'skill.read',
      actorPerson: actor.personId,
      channel: actor.channel,
      detail: { name },
    }),
  );
}

/** The design skills nobody in this organization read in the last day. */
export async function unreadDesignSkills(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT DISTINCT detail->>'name' AS name FROM journal
     WHERE action = 'skill.read' AND created_at > now() - interval '1 day'`,
  );
  const read = new Set(rows.map((r) => r.name));
  return DESIGN_SKILLS.filter((s) => !read.has(s));
}

/** Below these, a visitor sees a plain page (144): measured on the first screen of a computer. */
export const MIN_HERO_IMAGE = 0.12;
export const MIN_CONTENT_WIDTH = 0.6;

/** 144: what a visitor sees first, measured: an image of the subject, the width used. */
export function qualityFindings(
  pages: { device: 'desktop' | 'mobile'; facts: PageFacts | null }[],
): DesignFinding[] {
  const desktop = pages.find((p) => p.device === 'desktop')?.facts;
  if (!desktop) return [];
  const out: DesignFinding[] = [];
  if (typeof desktop.heroImage === 'number' && desktop.heroImage < MIN_HERO_IMAGE)
    out.push({
      code: 'quality.no_image',
      device: 'desktop',
      what: "The first screen shows no real image of the subject. Use the person's photos; otherwise a free photo library (licence for commercial use, credited in public/images/CREDITS.md).",
    });
  if (typeof desktop.contentWidth === 'number' && desktop.contentWidth < MIN_CONTENT_WIDTH)
    out.push({
      code: 'quality.narrow',
      device: 'desktop',
      what: `On a computer the content uses ${Math.round(desktop.contentWidth * 100)} % of the width: one narrow column with the rest empty. Lay it out for the screen (image beside text, sections side by side).`,
    });
  return out;
}

/** 144: the quality findings of the project's last review, or null when it was never reviewed. */
export async function lastQuality(client: Client, projectId: string): Promise<string[] | null> {
  const { rows } = await client.query<{ findings: string[] | null }>(
    `SELECT ARRAY(SELECT jsonb_array_elements_text(detail->'findings')) AS findings FROM journal
     WHERE project_id = $1 AND action = 'design.reviewed' ORDER BY created_at DESC LIMIT 1`,
    [projectId],
  );
  if (!rows[0]) return null;
  return (rows[0].findings ?? []).filter((f) => f.startsWith('quality.'));
}
