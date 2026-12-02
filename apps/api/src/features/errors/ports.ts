/** An issue as the person's error tracker groups it. */
export interface TrackedIssue {
  id: string;
  title: string;
  /** Where the error happened, when the tracker says (a function, a route). */
  culprit: string | null;
  count: number;
  level: string;
  lastSeen: string | null;
  link: string;
}

/**
 * The person's error tracker, behind a port (D-003): it lists their projects, reads the open
 * errors of one, and, when it can, asks itself to call Pono on each new one. Takes the opened
 * credential; keeps nothing.
 */
export interface ErrorTracker {
  readonly id: string;
  listProjects(credential: string): Promise<{ slug: string; name: string }[]>;
  issues(credential: string, project: string, limit: number): Promise<TrackedIssue[]>;
  /** true once installed; false when the tracker cannot (the person pastes the address). */
  addWebhook(credential: string, project: string, url: string): Promise<boolean>;
}

/** What a tracker's webhook says, whatever its shape (GlitchTip's, Sentry's). */
export interface IncomingAlert {
  project: string | null;
  title: string;
  issueId: string | null;
  link: string | null;
  uptime: boolean;
  level: 'warn' | 'bad';
}

/**
 * Reads an alert posted by a tracker. GlitchTip posts Slack-style attachments (a title, a link to
 * the issue, a « Project » field; « Uptime » in the text for a site that stopped answering); Sentry's
 * webhook posts the issue itself (project, message, url, level). Unknown shapes give null.
 */
export function readAlert(body: unknown): IncomingAlert | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const attachments = Array.isArray(b.attachments)
    ? (b.attachments as Record<string, unknown>[])
    : [];
  if (attachments.length) {
    const a = attachments[0]!;
    const fields = Array.isArray(a.fields)
      ? (a.fields as { title?: string; value?: string }[])
      : [];
    const link = typeof a.title_link === 'string' ? a.title_link : null;
    const uptime = /uptime/i.test(String(b.text ?? ''));
    return {
      project: fields.find((f) => /^project$/i.test(f.title ?? ''))?.value ?? null,
      title: String(a.title ?? b.text ?? 'Alert').slice(0, 300),
      issueId: link?.match(/issues\/(\d+)/)?.[1] ?? null,
      link,
      uptime,
      level: uptime ? 'bad' : 'warn',
    };
  }
  if (typeof b.message === 'string' || typeof b.project_slug === 'string') {
    const url = typeof b.url === 'string' ? b.url : null;
    return {
      project: (b.project_slug as string) ?? (b.project as string) ?? null,
      title: String(b.message ?? b.culprit ?? 'Error').slice(0, 300),
      issueId: url?.match(/issues\/(\d+)/)?.[1] ?? (typeof b.id === 'string' ? b.id : null),
      link: url,
      uptime: false,
      level: b.level === 'fatal' ? 'bad' : 'warn',
    };
  }
  return null;
}
