import {
  EMPTY_FILTERS,
  type AppState,
  type Cycle,
  type FilterCriteria,
  type GitHubRef,
  type Issue,
  type Project,
  type SavedView,
} from './types';

const LOCAL_STORAGE_KEY = 'openlinear_state_v1';

function todayIsoDate(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86400_000).toISOString().slice(0, 10);
}

const FALLBACK_NOW = new Date().toISOString();

const FALLBACK_STATE: AppState = {
  projects: [
    {
      id: 'proj-1',
      name: 'OpenLinear',
      key: 'LIN',
      color: '#5E6AD2',
      githubRepo: 'mackenziebirlymassie-lang/OpenLinear',
    },
    { id: 'proj-2', name: 'General', key: 'GEN', color: '#26B5CE' },
  ],
  cycles: [
    {
      id: 'cycle-1',
      name: 'Cycle 1',
      startDate: todayIsoDate(0),
      endDate: todayIsoDate(14),
      status: 'active',
    },
  ],
  savedViews: [],
  issues: [
    {
      id: 'LIN-1',
      title: 'Welcome to OpenLinear — tap + to create an issue',
      description:
        'Local-first, offline-ready issue tracker. Data persists locally and auto-updates via GitHub Releases.',
      status: 'todo',
      priority: 'high',
      projectId: 'proj-1',
      labels: ['setup'],
      parentId: null,
      cycleId: 'cycle-1',
      comments: [],
      activity: [],
      githubRef: null,
      createdAt: FALLBACK_NOW,
      updatedAt: FALLBACK_NOW,
    },
    {
      id: 'LIN-2',
      title: 'Use the Cycle Board and Roadmap to track focus',
      description: 'Switch between Inbox, Board, and Cycles & Roadmap views anytime.',
      status: 'in_progress',
      priority: 'medium',
      projectId: 'proj-1',
      labels: ['ux'],
      parentId: null,
      cycleId: 'cycle-1',
      comments: [],
      activity: [],
      githubRef: null,
      createdAt: FALLBACK_NOW,
      updatedAt: FALLBACK_NOW,
    },
  ],
};

function normalizeFilters(raw?: Partial<FilterCriteria> | null): FilterCriteria {
  return {
    statuses: Array.isArray(raw?.statuses) ? raw.statuses : [...EMPTY_FILTERS.statuses],
    priorities: Array.isArray(raw?.priorities) ? raw.priorities : [...EMPTY_FILTERS.priorities],
    projectIds: Array.isArray(raw?.projectIds) ? raw.projectIds : [...EMPTY_FILTERS.projectIds],
    labels: Array.isArray(raw?.labels) ? raw.labels : [...EMPTY_FILTERS.labels],
    cycleId: typeof raw?.cycleId === 'string' ? raw.cycleId : null,
    hideSubIssues: Boolean(raw?.hideSubIssues),
  };
}

export function normalizeState(raw: Partial<AppState> | null | undefined): AppState {
  const projects: Project[] = Array.isArray(raw?.projects)
    ? raw.projects.map((p) => ({
        id: p.id,
        name: p.name,
        key: p.key,
        color: p.color,
        ...(p.githubRepo ? { githubRepo: p.githubRepo } : {}),
      }))
    : FALLBACK_STATE.projects;

  const issues: Issue[] = Array.isArray(raw?.issues)
    ? raw.issues.map((issue) => ({
        id: issue.id,
        title: issue.title,
        description: issue.description ?? '',
        status: issue.status ?? 'todo',
        priority: issue.priority ?? 'none',
        projectId: issue.projectId ?? projects[0]?.id ?? 'proj-1',
        labels: Array.isArray(issue.labels) ? issue.labels : [],
        parentId: typeof issue.parentId === 'string' ? issue.parentId : null,
        cycleId: typeof issue.cycleId === 'string' ? issue.cycleId : null,
        comments: Array.isArray(issue.comments) ? issue.comments : [],
        activity: Array.isArray(issue.activity) ? issue.activity : [],
        githubRef: issue.githubRef ?? null,
        createdAt: issue.createdAt ?? new Date().toISOString(),
        updatedAt: issue.updatedAt ?? new Date().toISOString(),
      }))
    : [];

  const cycles: Cycle[] = Array.isArray(raw?.cycles) ? raw.cycles : [];
  const savedViews: SavedView[] = Array.isArray(raw?.savedViews)
    ? raw.savedViews.map((v) => ({
        id: v.id,
        name: v.name,
        filters: normalizeFilters(v.filters),
        viewMode: v.viewMode === 'board' ? 'board' : 'list',
      }))
    : [];

  return { projects, issues, cycles, savedViews };
}

export async function loadState(): Promise<{ state: AppState; syncedToDisk: boolean }> {
  try {
    const res = await fetch('/api/state');
    if (res.ok) {
      const data = normalizeState((await res.json()) as Partial<AppState>);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
      return { state: data, syncedToDisk: true };
    }
  } catch {
    // Fallback to localStorage when API server is unavailable
  }

  try {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (cached) {
      return {
        state: normalizeState(JSON.parse(cached) as Partial<AppState>),
        syncedToDisk: false,
      };
    }
  } catch {
    // Ignore parse errors
  }

  return { state: FALLBACK_STATE, syncedToDisk: false };
}

export async function saveState(state: AppState): Promise<boolean> {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface GitHubStatus {
  available: boolean;
  authenticated: boolean;
  account?: string;
}

export interface GitHubRepoSummary {
  nameWithOwner: string;
  isPrivate: boolean;
  url: string;
}

export interface ImportedGitHubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: string[];
  state: 'open' | 'closed';
}

export async function fetchGitHubStatus(): Promise<GitHubStatus> {
  try {
    const res = await fetch('/api/github/status');
    if (!res.ok) return { available: false, authenticated: false };
    return (await res.json()) as GitHubStatus;
  } catch {
    return { available: false, authenticated: false };
  }
}

export async function fetchGitHubRepos(): Promise<GitHubRepoSummary[]> {
  const res = await fetch('/api/github/repos');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to load GitHub repositories');
  }
  const data = (await res.json()) as { repos?: GitHubRepoSummary[] };
  return Array.isArray(data.repos) ? data.repos : [];
}

export async function importGitHubIssues(repo: string): Promise<ImportedGitHubIssue[]> {
  const res = await fetch('/api/github/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to import GitHub issues');
  }
  const data = (await res.json()) as { issues?: ImportedGitHubIssue[] };
  return Array.isArray(data.issues) ? data.issues : [];
}

export async function pushIssueToGitHub(payload: {
  repo: string;
  title: string;
  body: string;
  labels: string[];
}): Promise<GitHubRef> {
  const res = await fetch('/api/github/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to create GitHub issue');
  }
  return (await res.json()) as GitHubRef;
}

export async function setGitHubIssueState(payload: {
  repo: string;
  number: number;
  state: 'open' | 'closed';
}): Promise<{ ok: boolean; state: 'open' | 'closed' }> {
  const res = await fetch('/api/github/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to update GitHub issue state');
  }
  return (await res.json()) as { ok: boolean; state: 'open' | 'closed' };
}

export function connectLifecycleStream(): () => void {
  let source: EventSource | null = null;
  try {
    source = new EventSource('/api/events');
  } catch {
    // Ignore when running without server
  }

  const onPageHide = () => {
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/client-closing', '');
      }
    } catch {
      // Ignore beacon failures
    }
  };

  window.addEventListener('pagehide', onPageHide);

  return () => {
    window.removeEventListener('pagehide', onPageHide);
    if (source) {
      source.close();
    }
  };
}
