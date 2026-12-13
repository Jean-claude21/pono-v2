import type { VulnerabilityDatabase } from '../releases/guards.js';
import type { ChangedFile } from '../releases/guards.js';
import type { Connectable } from '../connections/ports.js';
import type { DeploymentStatus, LinkStatus } from './domain/state.js';

/** Every port takes the opened credential of its connection; adapters never keep it. */

export interface Repository {
  fullName: string;
  name: string;
  defaultBranch: string;
  url: string;
  private: boolean;
  pushedAt: Date | null;
  /** The main language the code host measured (085), when it says. */
  language?: string | null;
  /** The address the repository gives as its site, when it gives one. */
  homepage?: string | null;
}

/** Where the person chooses which repositories Pono may read, at the code host (085). */
export interface RepositoryAccess {
  /** Adds an account or an organisation. */
  install: string | null;
  /** Changes the choice of repositories, per account already allowed. */
  manage: { account: string; url: string }[];
}

/** An issue at the code host: a task (056). */
/** A milestone of the repository (076): its date and how many of its issues are closed. */
export interface Milestone {
  number: number;
  title: string;
  due: Date | null;
  open: number;
  closed: number;
  url: string;
}

export interface Issue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: string[];
  /** The due date of its milestone, when it has one. */
  due: Date | null;
  createdAt: Date;
  /** How the person names it at its source (« ENG-12 »), when not « #number » (080). */
  ref?: string;
}

/** An open security alert on a dependency, as the code host reports it. */
export interface DependencyAlert {
  number: number;
  package: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  summary: string;
  url: string;
}

export interface CodeHost {
  readonly id: string;
  listRepositories(credential: string): Promise<Repository[]>;
  /** The code host's pages to allow more repositories (085); absent when it has none. */
  repositoryAccess?(credential: string): Promise<RepositoryAccess>;
  repository(credential: string, fullName: string): Promise<Repository | null>;
  /**
   * Creates a repository in the person's own account, with its first files (phase 6); generated
   * from a starter template repository when one is named (D-016).
   */
  createRepository(
    credential: string,
    input: {
      name: string;
      private: boolean;
      description: string;
      files: Record<string, string>;
      starter?: string;
    },
  ): Promise<Repository>;
  /** The file names of a folder at a ref; empty when the folder does not exist. */
  listDirectory(credential: string, fullName: string, path: string, ref: string): Promise<string[]>;
  /** The folders directly inside a path (114: a pack of skills, one folder each). */
  listFolders(credential: string, fullName: string, path: string, ref: string): Promise<string[]>;
  /**
   * How a server reaches the repository with git, for one command at a time (D-020): its address
   * and an HTTP header to pass with `git -c http.extraHeader=…`. Never written into a git config.
   */
  gitAccess(credential: string, fullName: string): { url: string; header: string };
  /**
   * Lets a host read the repository (D-037): a read-only deploy key, and a push hook that starts its
   * builds. Absent when the code host cannot; a missing permission throws a 403 ProviderError.
   */
  grantReadKey?(
    credential: string,
    fullName: string,
    title: string,
    publicKey: string,
  ): Promise<void>;
  addPushHook?(credential: string, fullName: string, url: string): Promise<void>;
  /**
   * Pono's own signed webhook on the repository (082): finished workflows and deployment statuses.
   * Set once; set again, it only updates the events.
   */
  addEventHook?(credential: string, fullName: string, url: string, secret: string): Promise<void>;
  /** The repository's address for git over SSH, as a host clones it with a deploy key. */
  sshUrl?(fullName: string): string;
  /** Lets the repository serve as a starter that other repositories are generated from. */
  markAsTemplate(credential: string, fullName: string): Promise<void>;
  /** Open issues carrying `label`, pull requests left out: the project's tasks (056). */
  listIssues?(credential: string, fullName: string, label: string): Promise<Issue[]>;
  /** The repository's milestones (076), open and closed, for the Planning frieze. */
  listMilestones?(credential: string, fullName: string): Promise<Milestone[]>;
  /** Opens an issue (056): a task the person or their assistant adds. */
  createIssue?(
    credential: string,
    fullName: string,
    input: { title: string; body: string; labels: string[] },
  ): Promise<Issue>;
  /** Writes on an issue (056): how an attempt went, in the person's view of the task. */
  commentIssue?(credential: string, fullName: string, number: number, body: string): Promise<void>;
  /** Closes an issue (080): its task moved to another source. */
  closeIssue?(credential: string, fullName: string, number: number): Promise<void>;
  /** The code host's open security alerts on the dependencies (056); empty when it has none. */
  dependencyAlerts?(credential: string, fullName: string): Promise<DependencyAlert[]>;
  /** Open proposals (pull requests) towards the default branch (phase 5). */
  listProposals(credential: string, fullName: string, base: string): Promise<Proposal[]>;
  proposalFiles(credential: string, fullName: string, number: number): Promise<ChangedFile[]>;
  /** The files one commit changed, with their diff (070): what a task's attempt did. */
  commitFiles?(credential: string, fullName: string, sha: string): Promise<ChangedFile[]>;
  /** A file at a commit, or null when it does not exist. */
  fileAt(credential: string, fullName: string, path: string, ref: string): Promise<string | null>;
  /**
   * Proposes files in a pull request from `branch` (created from `base`, or updated when it exists).
   * Answers the open pull request: the person merges it, Pono never writes the base branch.
   */
  proposeFiles(
    credential: string,
    fullName: string,
    input: {
      base: string;
      branch: string;
      title: string;
      body: string;
      files: Record<string, string>;
    },
  ): Promise<{ number: number; url: string }>;
  /**
   * Opens the proposal from a branch already pushed (`dev`) towards `base`, or answers the one
   * open; null when the branch holds nothing `base` lacks (D-039).
   */
  /**
   * The project's own checks on a commit (105): check runs and statuses, Pono's own status left out.
   * « none » when the project has no CI.
   */
  checksOf?(
    credential: string,
    fullName: string,
    sha: string,
  ): Promise<{ state: 'passed' | 'pending' | 'failed' | 'none'; failing: string[] }>;
  openProposal?(
    credential: string,
    fullName: string,
    input: { base: string; branch: string; title: string; body: string },
  ): Promise<{ number: number; url: string } | null>;
  /** The `pono/release` status on a commit: the code host blocks the merge on it. */
  setReleaseStatus(
    credential: string,
    fullName: string,
    sha: string,
    state: 'success' | 'failure' | 'pending',
    description: string,
  ): Promise<void>;
  /**
   * Merges exactly this commit with a merge commit, so the proposed branch stays in the
   * production branch's history (a squash would make the next proposal conflict). Answers the
   * merge commit; refuses when the head moved.
   */
  merge(
    credential: string,
    fullName: string,
    number: number,
    sha: string,
  ): Promise<{ sha: string | null }>;
  /** Why a proposal cannot merge: `dirty` is a conflict, `behind` a head to bring up to date. */
  proposalState?(credential: string, fullName: string, number: number): Promise<string | null>;
  /**
   * How `head` stands against `base`: commits each side lacks, and whether their files differ.
   * `baseOnly` lists the commits of `base` that `head` lacks (newest first, at most 50).
   */
  compareBranches?(
    credential: string,
    fullName: string,
    base: string,
    head: string,
  ): Promise<BranchComparison>;
  /**
   * Brings `branch` back into `onto`'s history without changing a single file of `branch`: a merge
   * commit whose tree is `branch`'s own (git's `-s ours`). Used only when every commit `branch`
   * lacks is a release Pono itself merged, so nothing is lost. Answers the new head.
   */
  realignBranch?(
    credential: string,
    fullName: string,
    branch: string,
    onto: string,
  ): Promise<string>;
  /**
   * 140: merges `head` into `base` for real, files included (the code host's own merge). Used when
   * production received a change that did not come from `base` (the plan Pono wrote on its own
   * branch): `base` must carry it, or the next release from `base` would undo it. Answers the new
   * head, or null when `base` already had everything.
   */
  mergeBranch?(
    credential: string,
    fullName: string,
    base: string,
    head: string,
  ): Promise<string | null>;
  /** The repository's code at a ref, as an archive (036: the handover export). */
  archive?(credential: string, fullName: string, ref: string): Promise<Uint8Array>;
  /**
   * Hands the repository to another account (036): the code host asks the new owner to accept.
   * Only a person decides it, in the console.
   */
  transferRepository?(credential: string, fullName: string, newOwner: string): Promise<void>;
  /** Moves `branch` forward to `sha` when it is a descendant; false when it is not (no force). */
  fastForward?(credential: string, fullName: string, branch: string, sha: string): Promise<boolean>;
  /** Requires `pono/release` on the production branch, admins included. */
  protect(
    credential: string,
    fullName: string,
    branch: string,
  ): Promise<'protected' | 'unavailable_on_plan'>;
}

export interface BranchComparison {
  aheadBy: number;
  behindBy: number;
  /** How many files differ between the two heads (0: same content, whatever the history). */
  filesChanged: number;
  baseOnly: { sha: string; message: string }[];
}

export interface Proposal {
  number: number;
  title: string;
  headSha: string;
  branch: string;
  url: string;
}

export interface HostedSite {
  ref: string;
  productionUrl: string | null;
  productionBranch: string | null;
  /** When the provider last deployed it, to choose between two sites of one repository. */
  updatedAt: Date | null;
  /** 093: a picture of the live site the hosting took itself, when it takes one. */
  pictureUrl?: string | null;
}

export interface Deployment {
  externalId: string;
  environment: 'production' | 'preview';
  status: DeploymentStatus;
  url: string | null;
  commitSha: string | null;
  createdAt: Date;
  /** 093: a picture of this deployment, when the hosting takes one. */
  pictureUrl?: string | null;
}

export interface Hosting {
  readonly id: string;
  /** 093: hosts the hosting serves its pictures from; Pono relays only those (`*.` = subdomains). */
  readonly pictureHosts?: readonly string[];
  /** The site built from this repository, or null when none is. */
  findSite(credential: string, repository: Repository): Promise<HostedSite | null>;
  site(credential: string, ref: string): Promise<HostedSite | null>;
  deployments(credential: string, ref: string): Promise<Deployment[]>;
  /**
   * Puts the previous production deployment (of another commit) back online (phase 5), and says
   * which commit is live again. A 409 ProviderError when there is no previous one.
   */
  rollback(credential: string, ref: string): Promise<{ commitSha: string | null } | void>;
  /** 098: puts this production deployment back online, whichever it is. */
  restore?(credential: string, ref: string, deployment: string): Promise<void>;
  /**
   * Creates the site that builds this repository (D-037), in three steps the application chains
   * with the code host: a deploy key, the site linked to the repository, its first build.
   */
  newDeployKey?(credential: string): Promise<{ id: string; publicKey: string }>;
  createSite?(
    credential: string,
    input: {
      name: string;
      gitUrl: string;
      branch: string;
      deployKeyId: string;
      /** Branches also built, as previews: `dev`, which proposals come from (D-039). */
      previewBranches: string[];
    },
  ): Promise<{ site: HostedSite; pushHookUrl: string | null }>;
  startBuild?(credential: string, ref: string): Promise<void>;
  /**
   * 136 (D-141): writes the variables Pono filled for the project into the site's environment, the
   * production value for production builds and the development one for `dev` and previews. A
   * variable already there is replaced.
   */
  setVariables?(credential: string, ref: string, variables: ProvidedVariable[]): Promise<void>;
  /**
   * Creates the site from a repository the host reaches through its own app on the code host
   * (Vercel, D-042): no deploy key, no hook; every pushed branch builds, `dev` as a preview.
   */
  createLinkedSite?(
    credential: string,
    input: {
      name: string;
      repository: string;
      branch: string;
      /** False for a project launched from a template: production waits for its first release. */
      buildProduction?: boolean;
    },
  ): Promise<{ site: HostedSite }>;
  /** Builds a branch already pushed as a preview, at its head (D-039): `dev`, before any push. */
  buildBranch?(credential: string, ref: string, branch: string): Promise<void>;
}

/** A variable Pono filled (136): one value for production, one for development and previews. */
export interface ProvidedVariable {
  name: string;
  production: string;
  development: string;
}

export interface Database {
  readonly id: string;
  /** The database project named like the repository, or null. */
  findProject(credential: string, name: string): Promise<{ ref: string } | null>;
  /**
   * 136 (D-141): the project's database, made when it does not exist yet (or the one named like it),
   * with a production branch and a development one; their connection addresses come back once, to
   * be sealed at once. Smallest size, asleep when unused.
   */
  provision?(
    credential: string,
    name: string,
  ): Promise<{ ref: string; production: string; development: string }>;
}

export interface LinkChecker {
  check(url: string): Promise<LinkStatus>;
}

export interface WorkshopAdapters {
  codeHosts: CodeHost[];
  hostings: Hosting[];
  databases: Database[];
  links: LinkChecker;
  /** Known flaws of the packages a proposal installs (051); without it, the guard is not run. */
  vulnerabilities?: VulnerabilityDatabase;
  /** Trackers that can hold a project's tasks instead of the code host (080). */
  trackers?: TaskTracker[];
}

/** A tracker holding tasks (080): Linear today. `team` is where a project's tasks go. */
export interface TaskTracker extends Connectable {
  /** The teams the key sees: where a project's tasks can go. */
  teams(credential: string): Promise<{ id: string; name: string; key: string }[]>;
  /** Open issues of the team carrying `label`; numbers are the tracker's own, within the team. */
  listIssues(credential: string, team: string, label: string): Promise<Issue[]>;
  createIssue(
    credential: string,
    team: string,
    input: { title: string; body: string; labels: string[] },
  ): Promise<Issue>;
  commentIssue(credential: string, team: string, number: number, body: string): Promise<void>;
}
