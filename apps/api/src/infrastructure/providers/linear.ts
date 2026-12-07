import type { Issue, TaskTracker } from '../../features/projects/index.js';
import { fetchJson, ProviderError, type Fetch } from '../../platform/http.js';

const ID = 'linear';
const API = 'https://api.linear.app/graphql';

interface LinearIssue {
  number: number;
  identifier: string;
  title: string;
  description: string | null;
  url: string;
  dueDate: string | null;
  createdAt: string;
  labels: { nodes: { name: string }[] };
}

const ISSUE_FIELDS =
  'number identifier title description url dueDate createdAt labels { nodes { name } }';

function issue(i: LinearIssue): Issue {
  return {
    number: i.number,
    ref: i.identifier,
    title: i.title,
    body: i.description ?? '',
    url: i.url,
    labels: i.labels.nodes.map((l) => l.name),
    due: i.dueDate ? new Date(`${i.dueDate}T00:00:00Z`) : null,
    createdAt: new Date(i.createdAt),
  };
}

/**
 * Linear as a project's task source (080). A personal API key is sent as is; Linear answers a
 * refused key with 400 « Authentication required », taken here as a refusal.
 */
export function linearTracker(fetchImpl: Fetch): TaskTracker {
  const gql = async <T>(key: string, query: string, variables: Record<string, unknown> = {}) => {
    let answer: { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };
    try {
      answer = await fetchJson(fetchImpl, {
        provider: ID,
        url: API,
        method: 'POST',
        headers: { authorization: key },
        body: { query, variables },
      });
    } catch (error) {
      if (error instanceof ProviderError && error.status === 400)
        throw new ProviderError(ID, 401, 'Linear refused the key.');
      throw error;
    }
    if (answer.errors?.length || !answer.data) {
      const code = answer.errors?.[0]?.extensions?.code;
      throw new ProviderError(
        ID,
        code === 'AUTHENTICATION_ERROR' ? 401 : code === 'FORBIDDEN' ? 403 : 422,
        answer.errors?.[0]?.message ?? 'Linear answered without data.',
      );
    }
    return answer.data;
  };

  /** The team's « pono » label, made when it is missing: Pono's tasks carry it, as on GitHub. */
  const labelId = async (key: string, team: string, name: string) => {
    const found = await gql<{ issueLabels: { nodes: { id: string; name: string }[] } }>(
      key,
      `query($team: ID!, $name: String!) { issueLabels(filter: { name: { eqIgnoreCase: $name }, or: [{ team: { id: { eq: $team } } }, { team: { null: true } }] }) { nodes { id name } } }`,
      { team, name },
    );
    const id = found.issueLabels.nodes[0]?.id;
    if (id) return id;
    const made = await gql<{ issueLabelCreate: { issueLabel: { id: string } } }>(
      key,
      `mutation($team: String!, $name: String!) { issueLabelCreate(input: { name: $name, teamId: $team }) { issueLabel { id } } }`,
      { team, name },
    );
    return made.issueLabelCreate.issueLabel.id;
  };

  return {
    id: ID,
    kind: 'tasks',
    fields: ['token'],
    keyUrl: 'https://linear.app/settings/account/security',
    keyScopes: 'A personal API key (Read and Write)',
    serverDomains: ['api.linear.app'],
    async verify(fields) {
      const key = fields.token!;
      const me = await gql<{ viewer: { name: string; email: string } }>(
        key,
        '{ viewer { name email } }',
      );
      return { account: me.viewer.email || me.viewer.name, credential: key };
    },
    async teams(key) {
      const answer = await gql<{ teams: { nodes: { id: string; name: string; key: string }[] } }>(
        key,
        '{ teams(first: 100) { nodes { id name key } } }',
      );
      return answer.teams.nodes;
    },
    async listIssues(key, team, label) {
      const answer = await gql<{ issues: { nodes: LinearIssue[] } }>(
        key,
        `query($team: ID!, $label: String!) { issues(first: 100, filter: { team: { id: { eq: $team } }, labels: { name: { eqIgnoreCase: $label } }, state: { type: { nin: ["completed", "canceled"] } } }) { nodes { ${ISSUE_FIELDS} } } }`,
        { team, label },
      );
      return answer.issues.nodes.map(issue);
    },
    async createIssue(key, team, input) {
      const labelIds = await Promise.all(input.labels.map((l) => labelId(key, team, l)));
      const answer = await gql<{ issueCreate: { issue: LinearIssue } }>(
        key,
        `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { ${ISSUE_FIELDS} } } }`,
        { input: { teamId: team, title: input.title, description: input.body, labelIds } },
      );
      return issue(answer.issueCreate.issue);
    },
    async commentIssue(key, team, number, body) {
      const found = await gql<{ issues: { nodes: { id: string }[] } }>(
        key,
        `query($team: ID!, $number: Float!) { issues(first: 1, filter: { team: { id: { eq: $team } }, number: { eq: $number } }) { nodes { id } } }`,
        { team, number },
      );
      const id = found.issues.nodes[0]?.id;
      if (!id) throw new ProviderError(ID, 404, 'No such issue in the team.');
      await gql(
        key,
        `mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`,
        { input: { issueId: id, body } },
      );
    },
  };
}
