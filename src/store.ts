import defaultSeed from './defaultState.json';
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
  projects: defaultSeed.projects as Project[],
  cycles: [
    {
      id: 'cycle-1',
      name: 'Cycle 1',
      startDate: todayIsoDate(0),
      endDate: todayIsoDate(14),
      status: 'active',
      updatedAt: FALLBACK_NOW,
    },
  ],
  savedViews: [],
  deletedIds: {},
  issues: defaultSeed.issues.map((issue) => ({
    ...issue,
    status: issue.status as Issue['status'],
    priority: issue.priority as Issue['priority'],
    comments: [],
    activity: [],
    githubRef: null,
    createdAt: FALLBACK_NOW,
    updatedAt: FALLBACK_NOW,
  })),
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

  const deletedIds: Record<string, string> =
    raw?.deletedIds && typeof raw.deletedIds === 'object' ? { ...raw.deletedIds } : {};

  return { projects, issues, cycles, savedViews, deletedIds };
}

export async function loadState(): Promise<{
  state: AppState;
  syncedToDisk: boolean;
  loadFailed: boolean;
}> {
  let serverErrored = false;
  try {
    const res = await fetch('/api/state');
    if (res.ok) {
      const data = normalizeState((await res.json()) as Partial<AppState>);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
      return { state: data, syncedToDisk: true, loadFailed: false };
    }
    if (res.status >= 500) {
      serverErrored = true;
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
        loadFailed: serverErrored,
      };
    }
  } catch {
    // Ignore parse errors
  }

  return { state: FALLBACK_STATE, syncedToDisk: false, loadFailed: serverErrored };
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

export function mergeStates(local: AppState, remote: AppState): AppState {
  const deletedIds: Record<string, string> = { ...(remote.deletedIds ?? {}) };
  for (const [id, ts] of Object.entries(local.deletedIds ?? {})) {
    const prevTs = Date.parse(deletedIds[id] ?? '') || 0;
    const nextTs = Date.parse(ts) || 0;
    if (!deletedIds[id] || nextTs >= prevTs) {
      deletedIds[id] = ts;
    }
  }

  const isDeleted = (id: string, updatedAt?: string): boolean => {
    const delIso = deletedIds[id];
    if (!delIso) return false;
    if (!updatedAt) return true;
    return (Date.parse(delIso) || 0) >= (Date.parse(updatedAt) || 0);
  };

  const projectMap = new Map<string, Project>();
  for (const p of remote.projects) if (!isDeleted(p.id)) projectMap.set(p.id, p);
  for (const p of local.projects) {
    if (isDeleted(p.id)) continue;
    const existing = projectMap.get(p.id);
    projectMap.set(
      p.id,
      existing && !p.githubRepo && existing.githubRepo ? { ...p, githubRepo: existing.githubRepo } : p
    );
  }

  const cycleMap = new Map<string, Cycle>();
  for (const c of remote.cycles) {
    if (!isDeleted(c.id, c.updatedAt)) cycleMap.set(c.id, c);
  }
  for (const c of local.cycles) {
    if (isDeleted(c.id, c.updatedAt)) continue;
    const existing = cycleMap.get(c.id);
    if (!existing) {
      cycleMap.set(c.id, c);
      continue;
    }
    const localTs = Date.parse(c.updatedAt ?? '') || 0;
    const remoteTs = Date.parse(existing.updatedAt ?? '') || 0;
    cycleMap.set(c.id, remoteTs > localTs ? existing : c);
  }
  const mergedCycles = Array.from(cycleMap.values());
  const activeCycles = mergedCycles.filter((c) => c.status === 'active');
  if (activeCycles.length > 1) {
    activeCycles.sort((a, b) => (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0));
    const keepActiveId = activeCycles[0].id;
    for (let idx = 0; idx < mergedCycles.length; idx += 1) {
      if (mergedCycles[idx].status === 'active' && mergedCycles[idx].id !== keepActiveId) {
        mergedCycles[idx] = { ...mergedCycles[idx], status: 'completed' };
      }
    }
  }

  const viewMap = new Map<string, SavedView>();
  for (const v of remote.savedViews) if (!isDeleted(v.id)) viewMap.set(v.id, v);
  for (const v of local.savedViews) if (!isDeleted(v.id)) viewMap.set(v.id, v);

  const issueMap = new Map<string, Issue>();
  for (const i of remote.issues) {
    if (!isDeleted(i.id, i.updatedAt)) issueMap.set(i.id, i);
  }
  for (const i of local.issues) {
    if (isDeleted(i.id, i.updatedAt)) continue;
    const existing = issueMap.get(i.id);
    if (!existing) {
      issueMap.set(i.id, i);
      continue;
    }
    const localTs = Date.parse(i.updatedAt) || 0;
    const remoteTs = Date.parse(existing.updatedAt) || 0;
    issueMap.set(i.id, remoteTs > localTs ? existing : i);
  }

  return {
    projects: Array.from(projectMap.values()),
    cycles: mergedCycles,
    savedViews: Array.from(viewMap.values()),
    issues: Array.from(issueMap.values()),
    deletedIds,
  };
}

const SYNC_CFG_KEY = 'openlinear_sync_cfg';

export interface SyncConfig {
  gistId: string;
  token?: string;
}

export function readSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncConfig>;
      return {
        gistId: typeof parsed.gistId === 'string' ? parsed.gistId : '',
        token: typeof parsed.token === 'string' ? parsed.token : '',
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { gistId: '', token: '' };
}

export function saveSyncConfig(cfg: SyncConfig): void {
  localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
}

export async function syncWithGist(
  localState: AppState,
  cfg: SyncConfig,
  useDesktopServer: boolean
): Promise<{ merged: AppState; gistId: string }> {
  const gistId = cfg.gistId.trim();

  if (useDesktopServer) {
    const res = await fetch('/api/sync/gist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gistId, state: localState }),
    });
    const data = (await res.json()) as { gistId?: string; remoteState?: Partial<AppState> | null; error?: string };
    if (!res.ok || !data.gistId) {
      throw new Error(data.error || 'Gist sync failed');
    }
    if (!data.remoteState) {
      return { merged: localState, gistId: data.gistId };
    }
    const merged = mergeStates(localState, normalizeState(data.remoteState));
    const pushRes = await fetch('/api/sync/gist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gistId: data.gistId, state: merged, pushOnly: true }),
    });
    if (!pushRes.ok) {
      const pushErr = await pushRes.json().catch(() => ({}));
      throw new Error((pushErr as { error?: string }).error || 'Failed to push merged state to Gist');
    }
    return { merged, gistId: data.gistId };
  }

  const token = (cfg.token || '').trim();
  if (!token) {
    throw new Error('GitHub PAT (with gist scope) is required on mobile');
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (!gistId) {
    const createRes = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: 'openLinear Workspace Sync',
        public: false,
        files: { 'openlinear-sync.json': { content: JSON.stringify(localState, null, 2) } },
      }),
    });
    if (!createRes.ok) throw new Error(`GitHub Gist create failed (${createRes.status})`);
    const created = (await createRes.json()) as { id: string };
    return { merged: localState, gistId: created.id };
  }

  const getRes = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
  if (!getRes.ok) throw new Error(`GitHub Gist fetch failed (${getRes.status})`);
  const gist = (await getRes.json()) as {
    files?: Record<string, { content?: string }>;
  };
  const rawContent = gist.files?.['openlinear-sync.json']?.content;
  const merged = rawContent
    ? mergeStates(localState, normalizeState(JSON.parse(rawContent) as Partial<AppState>))
    : localState;

  const patchRes = await fetch(`https://api.github.com/gists/${gistId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      files: { 'openlinear-sync.json': { content: JSON.stringify(merged, null, 2) } },
    }),
  });
  if (!patchRes.ok) throw new Error(`GitHub Gist update failed (${patchRes.status})`);
  return { merged, gistId };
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
