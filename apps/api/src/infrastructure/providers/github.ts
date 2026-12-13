import type { Connectable } from '../../features/connections/index.js';
import type {
  CodeHost,
  DependencyAlert,
  Issue,
  Proposal,
  Repository,
} from '../../features/projects/index.js';
import type { ChangedFile } from '../../features/releases/guards.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

const ID = 'github';
const API = 'https://api.github.com';

interface RepoAnswer {
  full_name: string;
  name: string;
  default_branch: string;
  html_url: string;
  private: boolean;
  pushed_at: string | null;
  language?: string | null;
  homepage?: string | null;
}

function headers(token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'pono',
  };
}

interface IssueAnswer {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  labels: ({ name?: string } | string)[];
  milestone: { due_on: string | null } | null;
  created_at: string;
  pull_request?: unknown;
}

function issue(i: IssueAnswer): Issue {
  return {
    number: i.number,
    title: i.title,
    body: i.body ?? '',
    url: i.html_url,
    labels: i.labels.map((l) => (typeof l === 'string' ? l : (l.name ?? ''))).filter(Boolean),
    due: i.milestone?.due_on ? new Date(i.milestone.due_on) : null,
    createdAt: new Date(i.created_at),
  };
}

interface MilestoneAnswer {
  number: number;
  title: string;
  due_on: string | null;
  open_issues: number;
  closed_issues: number;
  html_url: string;
}

const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

function repository(r: RepoAnswer): Repository {
  return {
    fullName: r.full_name,
    name: r.name,
    defaultBranch: r.default_branch,
    url: r.html_url,
    private: r.private,
    pushedAt: r.pushed_at ? new Date(r.pushed_at) : null,
    language: r.language ?? null,
    homepage: r.homepage?.trim() || null,
  };
}

/** GitHub as a code host: the repositories the signed-in person can read. */
interface GitHubFile {
  filename: string;
  status: string;
  patch?: string;
  changes: number;
}

/** A file of a pull request or a commit, as Pono's guards read it. */
function changedFile(f: GitHubFile): ChangedFile {
  return {
    path: f.filename,
    status:
      f.status === 'removed'
        ? 'removed'
        : f.status === 'added'
          ? 'added'
          : f.status === 'renamed'
            ? 'renamed'
            : 'modified',
    patch: f.patch ?? (f.changes === 0 ? '' : null),
    binary: f.patch === undefined && f.changes === 0,
  };
}

export function githubCodeHost(fetchImpl: Fetch): CodeHost & Connectable {
  return {
    id: ID,
    kind: 'code_host',
    fields: ['token'],
    keyUrl: 'https://github.com/settings/tokens?type=beta',
    serverDomains: ['github.com', '*.github.com', '*.githubusercontent.com'],
    keyScopes:
      'Contents, Pull requests and Issues: read and write; Dependabot alerts and Metadata: read',
    async verify(fields) {
      const token = fields.token!;
      const user = await fetchJson<{ login: string }>(fetchImpl, {
        provider: ID,
        url: `${API}/user`,
        headers: headers(token),
      });
      return { account: user.login, credential: token };
    },
    async listRepositories(token) {
      const repos = await fetchJson<RepoAnswer[]>(fetchImpl, {
        provider: ID,
        url: `${API}/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member`,
        headers: headers(token),
      });
      return repos.map(repository);
    },
    // 085: Pono is a GitHub App; the person picks its repositories on GitHub, per account.
    async repositoryAccess(token) {
      const answer = await fetchJson<{
        installations: { app_slug: string; html_url: string; account: { login: string } | null }[];
      }>(fetchImpl, {
        provider: ID,
        url: `${API}/user/installations?per_page=100`,
        headers: headers(token),
      });
      const slug = answer.installations[0]?.app_slug;
      return {
        install: slug ? `https://github.com/apps/${slug}/installations/new` : null,
        manage: answer.installations.map((i) => ({
          account: i.account?.login ?? '',
          url: i.html_url,
        })),
      };
    },
    async createRepository(token, input) {
      let created: RepoAnswer;
      try {
        created = input.starter
          ? await fetchJson<RepoAnswer>(fetchImpl, {
              provider: ID,
              url: `${API}/repos/${input.starter}/generate`,
              method: 'POST',
              headers: headers(token),
              body: {
                name: input.name,
                private: input.private,
                description: input.description,
                include_all_branches: false,
              },
            })
          : await fetchJson<RepoAnswer>(fetchImpl, {
              provider: ID,
              url: `${API}/user/repos`,
              method: 'POST',
              headers: headers(token),
              body: {
                name: input.name,
                private: input.private,
                description: input.description,
                auto_init: true,
              },
            });
      } catch (error) {
        if (error instanceof ProviderError && error.status === 422) {
          throw new ProviderError(ID, 409, 'A repository of that name exists.');
        }
        throw error;
      }
      // A generated repository fills in a moment: writing before its first commit lands would be
      // overwritten by the generation. Wait for its default branch (up to about 40 seconds).
      if (input.starter)
        for (let attempt = 0; attempt < 20; attempt++) {
          const ready = await fetchJson(fetchImpl, {
            provider: ID,
            url: `${API}/repos/${created.full_name}/branches/${created.default_branch ?? 'main'}`,
            headers: headers(token),
          }).then(
            () => true,
            () => false,
          );
          if (ready) break;
          await new Promise((r) => setTimeout(r, 2000));
        }
      for (const [path, content] of Object.entries(input.files)) {
        // Even then, a first write may answer 404 or 409 for a moment.
        for (let attempt = 0; ; attempt++) {
          try {
            let sha: string | undefined;
            try {
              sha = (
                await fetchJson<{ sha: string }>(fetchImpl, {
                  provider: ID,
                  url: `${API}/repos/${created.full_name}/contents/${path}`,
                  headers: headers(token),
                })
              ).sha;
            } catch (error) {
              if (!(error instanceof ProviderError && error.status === 404)) throw error;
            }
            await fetchJson(fetchImpl, {
              provider: ID,
              url: `${API}/repos/${created.full_name}/contents/${path}`,
              method: 'PUT',
              headers: headers(token),
              body: {
                message: `chore: ${path} by Pono`,
                content: Buffer.from(content, 'utf8').toString('base64'),
                ...(sha ? { sha } : {}),
              },
            });
            break;
          } catch (error) {
            const retry =
              error instanceof ProviderError && (error.status === 404 || error.status === 409);
            if (!retry || attempt >= 5) throw error;
            await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          }
        }
      }
      return repository(created);
    },
    async listDirectory(token, fullName, path, ref) {
      try {
        const entries = await fetchJson<{ name: string; type: string }[] | { type: string }>(
          fetchImpl,
          {
            provider: ID,
            url: `${API}/repos/${fullName}/contents/${path}?ref=${encodeURIComponent(ref)}`,
            headers: headers(token),
          },
        );
        return Array.isArray(entries)
          ? entries.filter((e) => e.type === 'file').map((e) => e.name)
          : [];
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return [];
        throw error;
      }
    },
    async listFolders(token, fullName, path, ref) {
      try {
        const entries = await fetchJson<{ name: string; type: string }[] | { type: string }>(
          fetchImpl,
          {
            provider: ID,
            url: `${API}/repos/${fullName}/contents/${path}?ref=${encodeURIComponent(ref)}`,
            headers: headers(token),
          },
        );
        return Array.isArray(entries)
          ? entries.filter((e) => e.type === 'dir').map((e) => e.name)
          : [];
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return [];
        throw error;
      }
    },
    gitAccess(token, fullName) {
      return {
        url: `https://github.com/${fullName}.git`,
        header: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
      };
    },
    sshUrl: (fullName: string) => `git@github.com:${fullName}.git`,
    async grantReadKey(token, fullName, title, publicKey) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/keys`,
        method: 'POST',
        headers: headers(token),
        body: { title, key: publicKey, read_only: true },
      });
    },
    async addPushHook(token, fullName, url) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/hooks`,
        method: 'POST',
        headers: headers(token),
        body: {
          name: 'web',
          active: true,
          events: ['push'],
          config: { url, content_type: 'json' },
        },
      });
    },
    async addEventHook(token, fullName, url, secret) {
      const hooks = await fetchJson<{ id: number; config: { url?: string } }[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/hooks?per_page=100`,
        headers: headers(token),
      });
      const mine = hooks.find((h) => h.config.url === url);
      const body = {
        active: true,
        events: ['push', 'workflow_run', 'deployment_status'],
        config: { url, content_type: 'json', secret, insecure_ssl: '0' },
      };
      await fetchJson(fetchImpl, {
        provider: ID,
        url: mine ? `${API}/repos/${fullName}/hooks/${mine.id}` : `${API}/repos/${fullName}/hooks`,
        method: mine ? 'PATCH' : 'POST',
        headers: headers(token),
        body: mine ? body : { name: 'web', ...body },
      });
    },
    async markAsTemplate(token, fullName) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}`,
        method: 'PATCH',
        headers: headers(token),
        body: { is_template: true },
      });
    },
    async listIssues(token, fullName, label) {
      const issues = await fetchJson<IssueAnswer[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100`,
        headers: headers(token),
      });
      return issues.filter((i) => !i.pull_request).map(issue);
    },
    async listMilestones(token, fullName) {
      const list = await fetchJson<MilestoneAnswer[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/milestones?state=all&sort=due_on&per_page=100`,
        headers: headers(token),
      });
      return list.map((m) => ({
        number: m.number,
        title: m.title,
        due: m.due_on ? new Date(m.due_on) : null,
        open: m.open_issues,
        closed: m.closed_issues,
        url: m.html_url,
      }));
    },
    async createIssue(token, fullName, input) {
      return issue(
        await fetchJson<IssueAnswer>(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/issues`,
          method: 'POST',
          headers: headers(token),
          body: input,
        }),
      );
    },
    async commentIssue(token, fullName, number, body) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/issues/${number}/comments`,
        method: 'POST',
        headers: headers(token),
        body: { body },
      });
    },
    async closeIssue(token, fullName, number) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/issues/${number}`,
        method: 'PATCH',
        headers: headers(token),
        body: { state: 'closed', state_reason: 'not_planned' },
      });
    },
    async dependencyAlerts(token, fullName) {
      try {
        const alerts = await fetchJson<
          {
            number: number;
            html_url: string;
            dependency: { package: { name: string } };
            security_advisory: { summary: string; severity: string };
          }[]
        >(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/dependabot/alerts?state=open&per_page=100`,
          headers: headers(token),
        });
        return alerts.map((a): DependencyAlert => ({
          number: a.number,
          package: a.dependency.package.name,
          severity: (SEVERITIES as readonly string[]).includes(a.security_advisory.severity)
            ? (a.security_advisory.severity as DependencyAlert['severity'])
            : 'medium',
          summary: a.security_advisory.summary,
          url: a.html_url,
        }));
      } catch (error) {
        // Alerts turned off on the repository, or not readable with this access: none to report.
        if (error instanceof ProviderError && (error.status === 403 || error.status === 404))
          return [];
        throw error;
      }
    },
    async listProposals(token, fullName, base) {
      const pulls = await fetchJson<
        { number: number; title: string; html_url: string; head: { sha: string; ref: string } }[]
      >(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls?state=open&base=${encodeURIComponent(base)}&per_page=50`,
        headers: headers(token),
      });
      return pulls.map((p): Proposal => ({
        number: p.number,
        title: p.title,
        headSha: p.head.sha,
        branch: p.head.ref,
        url: p.html_url,
      }));
    },
    async proposalFiles(token, fullName, number) {
      const files = await fetchJson<GitHubFile[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls/${number}/files?per_page=100`,
        headers: headers(token),
      });
      return files.map(changedFile);
    },
    async commitFiles(token, fullName, sha) {
      const commit = await fetchJson<{ files?: GitHubFile[] }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/commits/${encodeURIComponent(sha)}`,
        headers: headers(token),
      });
      return (commit.files ?? []).slice(0, 100).map(changedFile);
    },
    async fileAt(token, fullName, path, ref) {
      try {
        const file = await fetchJson<{ content?: string; encoding?: string }>(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/contents/${path}?ref=${encodeURIComponent(ref)}`,
          headers: headers(token),
        });
        return file.content ? Buffer.from(file.content, 'base64').toString('utf8') : null;
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return null;
        throw error;
      }
    },
    async proposeFiles(token, fullName, input) {
      const base = await fetchJson<{ object: { sha: string } }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/git/ref/heads/${encodeURIComponent(input.base)}`,
        headers: headers(token),
      });
      try {
        await fetchJson(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/git/refs`,
          method: 'POST',
          headers: headers(token),
          body: { ref: `refs/heads/${input.branch}`, sha: base.object.sha },
        });
      } catch (error) {
        // The branch exists from an earlier proposal: its files are updated in place.
        if (!(error instanceof ProviderError && error.status === 422)) throw error;
      }
      for (const [path, content] of Object.entries(input.files)) {
        let sha: string | undefined;
        try {
          sha = (
            await fetchJson<{ sha: string }>(fetchImpl, {
              provider: ID,
              url: `${API}/repos/${fullName}/contents/${path}?ref=${encodeURIComponent(input.branch)}`,
              headers: headers(token),
            })
          ).sha;
        } catch (error) {
          if (!(error instanceof ProviderError && error.status === 404)) throw error;
        }
        await fetchJson(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/contents/${path}`,
          method: 'PUT',
          headers: headers(token),
          body: {
            message: `chore: ${path} by Pono`,
            branch: input.branch,
            content: Buffer.from(content, 'utf8').toString('base64'),
            ...(sha ? { sha } : {}),
          },
        });
      }
      const [owner] = fullName.split('/');
      const open = await fetchJson<{ number: number; html_url: string }[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls?state=open&head=${owner}:${encodeURIComponent(input.branch)}`,
        headers: headers(token),
      });
      if (open[0]) return { number: open[0].number, url: open[0].html_url };
      const pull = await fetchJson<{ number: number; html_url: string }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls`,
        method: 'POST',
        headers: headers(token),
        body: { title: input.title, body: input.body, head: input.branch, base: input.base },
      });
      return { number: pull.number, url: pull.html_url };
    },
    async openProposal(token, fullName, input) {
      const [owner] = fullName.split('/');
      const open = await fetchJson<{ number: number; html_url: string }[]>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls?state=open&base=${encodeURIComponent(input.base)}&head=${owner}:${encodeURIComponent(input.branch)}`,
        headers: headers(token),
      });
      if (open[0]) return { number: open[0].number, url: open[0].html_url };
      try {
        const pull = await fetchJson<{ number: number; html_url: string }>(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/pulls`,
          method: 'POST',
          headers: headers(token),
          body: { title: input.title, body: input.body, head: input.branch, base: input.base },
        });
        return { number: pull.number, url: pull.html_url };
      } catch (error) {
        // « No commits between »: the branch holds nothing new, or does not exist.
        if (error instanceof ProviderError && error.status === 422) return null;
        throw error;
      }
    },
    async checksOf(token, fullName, sha) {
      const runs = await fetchJson<{
        check_runs: { name: string; status: string; conclusion: string | null }[];
      }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/commits/${sha}/check-runs?per_page=100`,
        headers: headers(token),
      }).catch(() => ({ check_runs: [] }));
      const combined = await fetchJson<{ statuses: { context: string; state: string }[] }>(
        fetchImpl,
        {
          provider: ID,
          url: `${API}/repos/${fullName}/commits/${sha}/status`,
          headers: headers(token),
        },
      ).catch(() => ({ statuses: [] }));
      const checks = [
        ...runs.check_runs.map((r) => ({
          name: r.name,
          state:
            r.status !== 'completed'
              ? 'pending'
              : ['success', 'neutral', 'skipped'].includes(r.conclusion ?? '')
                ? 'passed'
                : 'failed',
        })),
        ...combined.statuses
          .filter((x) => x.context !== 'pono/release')
          .map((x) => ({
            name: x.context,
            state: x.state === 'success' ? 'passed' : x.state === 'pending' ? 'pending' : 'failed',
          })),
      ];
      if (!checks.length) return { state: 'none' as const, failing: [] };
      const failing = checks.filter((c) => c.state === 'failed').map((c) => c.name);
      if (failing.length) return { state: 'failed' as const, failing };
      if (checks.some((c) => c.state === 'pending'))
        return { state: 'pending' as const, failing: [] };
      return { state: 'passed' as const, failing: [] };
    },
    async setReleaseStatus(token, fullName, sha, state, description) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/statuses/${sha}`,
        method: 'POST',
        headers: headers(token),
        body: { state, context: 'pono/release', description: description.slice(0, 140) },
      });
    },
    async merge(token, fullName, number, sha) {
      // A merge commit, never a squash: the proposed branch stays in production's history, so the
      // next proposal from the same branch does not conflict with this one.
      const merged = await fetchJson<{ sha?: string } | undefined>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/pulls/${number}/merge`,
        method: 'PUT',
        headers: headers(token),
        body: { sha, merge_method: 'merge' },
      });
      return { sha: merged?.sha ?? null };
    },
    async proposalState(token, fullName, number) {
      // GitHub computes mergeability in the background: a first read may answer null.
      for (let attempt = 0; attempt < 3; attempt++) {
        const pull = await fetchJson<{ mergeable_state?: string | null }>(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/pulls/${number}`,
          headers: headers(token),
        });
        if (pull.mergeable_state && pull.mergeable_state !== 'unknown') return pull.mergeable_state;
        await new Promise((r) => setTimeout(r, 1000));
      }
      return null;
    },
    async compareBranches(token, fullName, base, head) {
      const ahead = await fetchJson<{
        ahead_by: number;
        behind_by: number;
        files?: unknown[];
      }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=1`,
        headers: headers(token),
      });
      let baseOnly: { sha: string; message: string }[] = [];
      if (ahead.behind_by > 0) {
        const back = await fetchJson<{ commits: { sha: string; commit: { message: string } }[] }>(
          fetchImpl,
          {
            provider: ID,
            url: `${API}/repos/${fullName}/compare/${encodeURIComponent(head)}...${encodeURIComponent(base)}?per_page=50`,
            headers: headers(token),
          },
        );
        baseOnly = back.commits
          .map((c) => ({ sha: c.sha, message: c.commit.message.split('\n')[0] ?? '' }))
          .reverse();
      }
      return {
        aheadBy: ahead.ahead_by,
        behindBy: ahead.behind_by,
        filesChanged: ahead.files?.length ?? 0,
        baseOnly,
      };
    },
    async realignBranch(token, fullName, branch, onto) {
      const ref = (b: string) =>
        fetchJson<{ object: { sha: string } }>(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/git/ref/heads/${encodeURIComponent(b)}`,
          headers: headers(token),
        });
      const [head, base] = await Promise.all([ref(branch), ref(onto)]);
      const commit = await fetchJson<{ tree: { sha: string } }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/git/commits/${head.object.sha}`,
        headers: headers(token),
      });
      const merge = await fetchJson<{ sha: string }>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/git/commits`,
        method: 'POST',
        headers: headers(token),
        body: {
          message: `chore: bring ${branch} back into ${onto}'s history (Pono, no file changed)`,
          tree: commit.tree.sha,
          parents: [head.object.sha, base.object.sha],
        },
      });
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/git/refs/heads/${encodeURIComponent(branch)}`,
        method: 'PATCH',
        headers: headers(token),
        body: { sha: merge.sha, force: false },
      });
      return merge.sha;
    },
    async archive(token, fullName, ref) {
      const r = await fetchImpl(`${API}/repos/${fullName}/zipball/${encodeURIComponent(ref)}`, {
        headers: headers(token),
        redirect: 'follow',
        signal: AbortSignal.timeout(60_000),
      }).catch(() => null);
      if (!r) throw new ProviderError(ID, null, 'No answer: archive');
      if (!r.ok) throw new ProviderError(ID, r.status, `${ID} answered ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    },
    async transferRepository(token, fullName, newOwner) {
      await fetchJson(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/transfer`,
        method: 'POST',
        headers: headers(token),
        body: { new_owner: newOwner },
      });
    },
    async mergeBranch(token, fullName, base, head) {
      const merged = await fetchJson<{ sha: string } | undefined>(fetchImpl, {
        provider: ID,
        url: `${API}/repos/${fullName}/merges`,
        method: 'POST',
        headers: headers(token),
        body: { base, head, commit_message: `chore: bring ${head} into ${base} (Pono)` },
      });
      return merged?.sha ?? null;
    },
    async fastForward(token, fullName, branch, sha) {
      try {
        await fetchJson(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/git/refs/heads/${encodeURIComponent(branch)}`,
          method: 'PATCH',
          headers: headers(token),
          body: { sha, force: false },
        });
        return true;
      } catch (error) {
        // 422: not a fast-forward (the branch moved on meanwhile); nothing is forced.
        if (error instanceof ProviderError && error.status === 422) return false;
        throw error;
      }
    },
    async protect(token, fullName, branch) {
      try {
        await fetchJson(fetchImpl, {
          provider: ID,
          url: `${API}/repos/${fullName}/branches/${encodeURIComponent(branch)}/protection`,
          method: 'PUT',
          headers: headers(token),
          body: {
            required_status_checks: { strict: false, contexts: ['pono/release'] },
            enforce_admins: true,
            required_pull_request_reviews: null,
            restrictions: null,
          },
        });
        return 'protected';
      } catch (error) {
        // Branch protection on a private repository needs a paid plan (D-004 of the first Pono).
        if (error instanceof ProviderError && error.status === 403) return 'unavailable_on_plan';
        throw error;
      }
    },
    async repository(token, fullName) {
      try {
        return repository(
          await fetchJson<RepoAnswer>(fetchImpl, {
            provider: ID,
            url: `${API}/repos/${fullName}`,
            headers: headers(token),
          }),
        );
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return null;
        throw error;
      }
    },
  };
}
