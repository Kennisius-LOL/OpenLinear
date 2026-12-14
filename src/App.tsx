import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  CalendarRange,
  CheckCircle2,
  Command,
  Download,
  Filter,
  GitBranch,
  Inbox,
  Kanban,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Zap,
} from 'lucide-react';
import { CyclesView } from './components/CyclesView';
import { FilterBar } from './components/FilterBar';
import { PriorityDot, StatusIcon } from './components/Icons';
import { IssueDetailView } from './components/IssueDetailView';
import {
  CommandPalette,
  CreateIssueModal,
  CreateProjectModal,
  ImportReposModal,
  PROJECT_COLORS,
  SyncModal,
} from './components/Modals';
import {
  connectLifecycleStream,
  fetchGitHubStatus,
  importGitHubIssues,
  loadState,
  mergeStates,
  normalizeState,
  saveState,
  saveSyncConfig,
  syncWithGist,
  type GitHubRepoSummary,
  type GitHubStatus,
  type SyncConfig,
} from './store';
import {
  EMPTY_FILTERS,
  PRIORITY_META,
  STATUS_META,
  hasActiveFilters,
  type ActivityEntry,
  type AppState,
  type Cycle,
  type FilterCriteria,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type Project,
  type SavedView,
  type ViewMode,
} from './types';
import { copyToClipboard, nextIssueId, toBranchName } from './utils/git';

interface UpdateStatusPayload {
  state: 'available' | 'downloading' | 'permission' | 'ready' | 'uptodate' | 'busy' | 'error';
  silent?: boolean;
  current?: string;
  latest?: string;
  url?: string;
  progress?: number;
  message?: string;
}

declare global {
  interface Window {
    AndroidUpdater?: {
      getAppVersion: () => string;
      checkForUpdate: (silent: boolean) => void;
      downloadAndInstall: (apkUrl: string) => void;
      openInstallSettings: () => void;
      retryInstall: () => void;
    };
    AndroidBridge?: {
      saveFile: (filename: string, mimeType: string, content: string) => void;
    };
    __onUpdateStatus?: (payload: UpdateStatusPayload) => void;
    __onAndroidBack?: () => boolean;
  }
}

type FilterScope = 'all' | 'active' | 'backlog' | 'done' | 'urgent' | 'cycles' | string;

const PRIORITY_RANK: Record<IssuePriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

function makeActivity(message: string): ActivityEntry {
  return {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    message,
    createdAt: new Date().toISOString(),
  };
}

function addDaysIso(dateStr: string, days: number): string {
  const base = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date();
  return new Date(base.getTime() + days * 86400_000).toISOString().slice(0, 10);
}

export function App() {
  const [state, setState] = useState<AppState>({
    projects: [],
    issues: [],
    cycles: [],
    savedViews: [],
  });
  const [loaded, setLoaded] = useState(false);
  const [syncedToDisk, setSyncedToDisk] = useState(false);

  const [scope, setScope] = useState<FilterScope>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<FilterCriteria>({ ...EMPTY_FILTERS });
  const [showFilters, setShowFilters] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);

  const [showCreateIssue, setShowCreateIssue] = useState(false);
  const [createCycleOverride, setCreateCycleOverride] = useState<string | null>(null);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [showImportRepos, setShowImportRepos] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [dragOverCol, setDragOverCol] = useState<IssueStatus | null>(null);
  const [syncingGh, setSyncingGh] = useState(false);
  const [syncingGist, setSyncingGist] = useState(false);
  const [ghStatus, setGhStatus] = useState<GitHubStatus>({ available: false, authenticated: false });
  const [appVersion] = useState<string | null>(() => window.AndroidUpdater?.getAppVersion() ?? null);
  const [updateInfo, setUpdateInfo] = useState<UpdateStatusPayload | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const disconnect = connectLifecycleStream();
    loadState().then(({ state: initial, syncedToDisk: synced }) => {
      setState(initial);
      setSyncedToDisk(synced);
      setLoaded(true);
    });
    fetchGitHubStatus().then(setGhStatus);

    let otaTimer: number | null = null;
    if (window.AndroidUpdater) {
      window.__onUpdateStatus = (payload) => {
        if (payload.state === 'available' || payload.state === 'downloading' || payload.state === 'permission' || payload.state === 'ready') {
          setUpdateInfo(payload);
        } else if (payload.state === 'uptodate') {
          setUpdateInfo(null);
          if (!payload.silent) notify(`Already on latest v${payload.current ?? appVersion ?? '1.0'}`);
        } else if (payload.state === 'busy') {
          notify('Update check already in progress');
        } else if (payload.state === 'error' && !payload.silent) {
          notify(payload.message || 'Update check failed');
        }
      };
      otaTimer = window.setTimeout(() => {
        window.AndroidUpdater?.checkForUpdate(true);
      }, 1500);
    }

    return () => {
      disconnect();
      if (otaTimer) window.clearTimeout(otaTimer);
      if (window.__onUpdateStatus) delete window.__onUpdateStatus;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [notify, appVersion]);

  useEffect(() => {
    window.__onAndroidBack = () => {
      if (showCreateIssue || showProjectModal || showImportRepos || showSyncModal || showPalette) {
        setShowCreateIssue(false);
        setShowProjectModal(false);
        setEditingProject(null);
        setShowImportRepos(false);
        setShowSyncModal(false);
        setShowPalette(false);
        return true;
      }
      if (activeIssueId) {
        setActiveIssueId(null);
        return true;
      }
      if (scope !== 'all') {
        setScope('all');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__onAndroidBack;
    };
  }, [
    showCreateIssue,
    showProjectModal,
    showImportRepos,
    showSyncModal,
    showPalette,
    activeIssueId,
    scope,
  ]);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = normalizeState(JSON.parse(text) as Partial<AppState>);
        setState((prev) => mergeStates(prev, parsed));
        setShowSyncModal(false);
        notify(`Imported & merged ${parsed.issues.length} issue(s)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Invalid JSON backup file');
      }
    },
    [notify]
  );

  const handleSyncGist = useCallback(
    async (cfg: SyncConfig) => {
      setSyncingGist(true);
      try {
        const { merged, gistId } = await syncWithGist(state, cfg, !appVersion);
        saveSyncConfig({ ...cfg, gistId });
        setState(merged);
        notify(`Synced with Gist ${gistId.slice(0, 8)}...`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gist sync failed');
      } finally {
        setSyncingGist(false);
      }
    },
    [state, appVersion, notify]
  );

  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      saveState(state).then((ok) => setSyncedToDisk(ok));
    }, 150);
    return () => clearTimeout(timer);
  }, [state, loaded]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of state.projects) map.set(p.id, p);
    return map;
  }, [state.projects]);

  const issueMap = useMemo(() => {
    const map = new Map<string, Issue>();
    for (const i of state.issues) map.set(i.id, i);
    return map;
  }, [state.issues]);

  const subIssueStats = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const issue of state.issues) {
      if (!issue.parentId) continue;
      const cur = map.get(issue.parentId) ?? { total: 0, done: 0 };
      cur.total += 1;
      if (issue.status === 'done') cur.done += 1;
      map.set(issue.parentId, cur);
    }
    return map;
  }, [state.issues]);

  const allLabels = useMemo(() => {
    const set = new Set<string>();
    for (const issue of state.issues) {
      for (const lbl of issue.labels) set.add(lbl);
    }
    return Array.from(set).sort();
  }, [state.issues]);

  const activeCycle = useMemo(
    () => state.cycles.find((c) => c.status === 'active') ?? null,
    [state.cycles]
  );

  const currentProject = useMemo(
    () => (scope.startsWith('proj-') ? projectMap.get(scope) ?? null : null),
    [scope, projectMap]
  );

  const activeIssue = useMemo(
    () => (activeIssueId ? issueMap.get(activeIssueId) ?? null : null),
    [activeIssueId, issueMap]
  );

  const telemetry = useMemo(() => {
    const scopedPool = currentProject
      ? state.issues.filter((i) => i.projectId === currentProject.id)
      : state.issues;
    const total = scopedPool.length;
    const inProgress = scopedPool.filter((i) => i.status === 'in_progress').length;
    const todo = scopedPool.filter((i) => i.status === 'todo').length;
    const urgent = scopedPool.filter(
      (i) => i.priority === 'urgent' && i.status !== 'done' && i.status !== 'canceled'
    ).length;
    const done = scopedPool.filter((i) => i.status === 'done').length;
    const velocityPct = total > 0 ? Math.round((done / total) * 100) : 0;

    const cycleIssues = activeCycle
      ? state.issues.filter((i) => i.cycleId === activeCycle.id)
      : state.issues;
    const cycleDone = cycleIssues.filter((i) => i.status === 'done').length;
    const cyclePct = cycleIssues.length > 0 ? Math.round((cycleDone / cycleIssues.length) * 100) : 0;

    return {
      total,
      inProgress,
      todo,
      urgent,
      done,
      velocityPct,
      cycleTotal: cycleIssues.length,
      cycleDone,
      cyclePct,
    };
  }, [state.issues, currentProject, activeCycle]);

  const focusIssue = useMemo(() => {
    const candidates = state.issues.filter(
      (i) => i.status !== 'done' && i.status !== 'canceled'
    );
    if (candidates.length === 0) return null;
    return [...candidates].sort((a, b) => {
      const aInProg = a.status === 'in_progress' ? 0 : 1;
      const bInProg = b.status === 'in_progress' ? 0 : 1;
      if (aInProg !== bInProg) return aInProg - bInProg;
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    })[0];
  }, [state.issues]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.issues.filter((issue) => {
      if (scope === 'active' && issue.status !== 'in_progress') return false;
      if (scope === 'todo' && issue.status !== 'todo') return false;
      if (scope === 'backlog' && issue.status !== 'backlog') return false;
      if (scope === 'done' && issue.status !== 'done') return false;
      if (
        scope === 'urgent' &&
        (issue.priority !== 'urgent' || issue.status === 'done' || issue.status === 'canceled')
      ) {
        return false;
      }
      if (scope.startsWith('proj-') && issue.projectId !== scope) return false;

      if (filters.statuses.length > 0 && !filters.statuses.includes(issue.status)) return false;
      if (filters.priorities.length > 0 && !filters.priorities.includes(issue.priority)) return false;
      if (filters.projectIds.length > 0 && !filters.projectIds.includes(issue.projectId)) return false;
      if (filters.labels.length > 0 && !filters.labels.some((l) => issue.labels.includes(l))) {
        return false;
      }
      if (filters.cycleId && issue.cycleId !== filters.cycleId) return false;
      if (filters.hideSubIssues && issue.parentId !== null) return false;

      if (!q) return true;
      return (
        issue.id.toLowerCase().includes(q) ||
        issue.title.toLowerCase().includes(q) ||
        issue.description.toLowerCase().includes(q) ||
        issue.labels.some((l) => l.toLowerCase().includes(q))
      );
    });
  }, [state.issues, scope, search, filters]);

  const groupedByStatus = useMemo(() => {
    const statuses: IssueStatus[] = ['in_progress', 'todo', 'backlog', 'done', 'canceled'];
    return statuses.map((status) => ({
      status,
      items: filteredIssues.filter((i) => i.status === status),
    }));
  }, [filteredIssues]);

  const flatVisibleIds = useMemo(
    () => groupedByStatus.flatMap((g) => g.items.map((i) => i.id)),
    [groupedByStatus]
  );

  const recordUpdateIssue = useCallback(
    (id: string, patch: Partial<Issue>, activityMsg?: string) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        issues: prev.issues.map((i) => {
          if (i.id !== id) return i;
          const nextActivity = activityMsg
            ? [...i.activity, makeActivity(activityMsg)]
            : i.activity;
          return { ...i, ...patch, activity: nextActivity, updatedAt: now };
        }),
      }));
    },
    []
  );

  const handleCopyBranch = useCallback(
    async (issue: Issue, withCheckout = false) => {
      const branch = toBranchName(issue);
      const text = withCheckout ? `git checkout -b ${branch}` : branch;
      const ok = await copyToClipboard(text);
      notify(ok ? `Copied: ${text}` : 'Failed to copy to clipboard');
    },
    [notify]
  );

  const handleExportJson = useCallback(() => {
    const filename = `openlinear-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const json = JSON.stringify(state, null, 2);
    if (window.AndroidBridge?.saveFile) {
      window.AndroidBridge.saveFile(filename, 'application/json', json);
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify(`Exported ${filename}`);
  }, [state, notify]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (showCreateIssue || showProjectModal || showPalette) {
          setShowCreateIssue(false);
          setShowProjectModal(false);
          setEditingProject(null);
          setShowPalette(false);
          return;
        }
        if (activeIssueId && !isTyping) {
          setActiveIssueId(null);
          return;
        }
        return;
      }

      if (isTyping || showCreateIssue || showProjectModal || showPalette) return;

      if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setCreateCycleOverride(null);
        setShowCreateIssue(true);
      } else if (e.key === '/' && !activeIssueId) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'v' && !activeIssueId && scope !== 'cycles') {
        e.preventDefault();
        setViewMode((m) => (m === 'list' ? 'board' : 'list'));
      } else if (e.key.toLowerCase() === 'f' && !activeIssueId && scope !== 'cycles') {
        e.preventDefault();
        setShowFilters((v) => !v);
      } else if (!activeIssueId && scope !== 'cycles' && e.key.toLowerCase() === 'j' && flatVisibleIds.length > 0) {
        e.preventDefault();
        const idx = selectedId ? flatVisibleIds.indexOf(selectedId) : -1;
        setSelectedId(flatVisibleIds[Math.min(idx + 1, flatVisibleIds.length - 1)]);
      } else if (!activeIssueId && scope !== 'cycles' && e.key.toLowerCase() === 'k' && flatVisibleIds.length > 0) {
        e.preventDefault();
        const idx = selectedId ? flatVisibleIds.indexOf(selectedId) : 0;
        setSelectedId(flatVisibleIds[Math.max(idx - 1, 0)]);
      } else if (!activeIssueId && e.key === 'Enter' && selectedId) {
        setActiveIssueId(selectedId);
      } else if (selectedId && ['1', '2', '3', '4', '5'].includes(e.key)) {
        const map: Record<string, IssueStatus> = {
          '1': 'backlog',
          '2': 'todo',
          '3': 'in_progress',
          '4': 'done',
          '5': 'canceled',
        };
        const nextStatus = map[e.key];
        recordUpdateIssue(
          selectedId,
          { status: nextStatus },
          `Status changed to ${STATUS_META[nextStatus].label}`
        );
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flatVisibleIds,
    selectedId,
    activeIssueId,
    scope,
    showCreateIssue,
    showProjectModal,
    showPalette,
    recordUpdateIssue,
  ]);

  function createIssue(input: {
    title: string;
    description: string;
    status: IssueStatus;
    priority: IssuePriority;
    projectId: string;
    cycleId: string | null;
    parentId: string | null;
    labels: string[];
  }) {
    const project = projectMap.get(input.projectId) ?? state.projects[0];
    const now = new Date().toISOString();
    const newIssue: Issue = {
      id: nextIssueId(state.issues, project?.key ?? 'LIN'),
      title: input.title.trim(),
      description: input.description.trim(),
      status: input.status,
      priority: input.priority,
      projectId: project?.id ?? 'proj-1',
      labels: input.labels,
      parentId: input.parentId,
      cycleId: input.cycleId,
      comments: [],
      activity: [makeActivity('Created issue')],
      githubRef: null,
      createdAt: now,
      updatedAt: now,
    };
    setState((prev) => ({ ...prev, issues: [newIssue, ...prev.issues] }));
    setSelectedId(newIssue.id);
    setShowCreateIssue(false);
    setCreateCycleOverride(null);
  }

  function createSubIssue(parent: Issue, title: string) {
    const project = projectMap.get(parent.projectId) ?? state.projects[0];
    const now = new Date().toISOString();
    const child: Issue = {
      id: nextIssueId(state.issues, project?.key ?? 'LIN'),
      title,
      description: '',
      status: 'todo',
      priority: 'medium',
      projectId: parent.projectId,
      labels: [],
      parentId: parent.id,
      cycleId: parent.cycleId,
      comments: [],
      activity: [makeActivity(`Created as sub-issue of ${parent.id}`)],
      githubRef: null,
      createdAt: now,
      updatedAt: now,
    };
    setState((prev) => ({
      ...prev,
      issues: prev.issues
        .map((i) =>
          i.id === parent.id
            ? { ...i, activity: [...i.activity, makeActivity(`Added sub-issue ${child.id}`)], updatedAt: now }
            : i
        )
        .concat(child),
    }));
  }

  function deleteIssue(id: string) {
    setState((prev) => ({
      ...prev,
      issues: prev.issues
        .filter((i) => i.id !== id)
        .map((i) => (i.parentId === id ? { ...i, parentId: null } : i)),
    }));
    if (selectedId === id) setSelectedId(null);
    if (activeIssueId === id) setActiveIssueId(null);
  }

  function addComment(issueId: string, body: string) {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      issues: prev.issues.map((i) =>
        i.id === issueId
          ? {
              ...i,
              comments: [
                ...i.comments,
                { id: `cmt-${Date.now()}`, body, createdAt: now, author: 'You' },
              ],
              updatedAt: now,
            }
          : i
      ),
    }));
  }

  function deleteComment(issueId: string, commentId: string) {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      issues: prev.issues.map((i) =>
        i.id === issueId
          ? {
              ...i,
              comments: i.comments.filter((c) => c.id !== commentId),
              updatedAt: now,
            }
          : i
      ),
    }));
  }

  function saveProject(input: {
    name: string;
    key: string;
    color: string;
    githubRepo?: string;
  }) {
    if (editingProject) {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === editingProject.id ? { ...p, ...input } : p
        ),
      }));
      notify(`Updated ${input.name}`);
    } else {
      const newProj: Project = {
        id: `proj-${Date.now()}`,
        ...input,
      };
      setState((prev) => ({ ...prev, projects: [...prev.projects, newProj] }));
      setScope(newProj.id);
      setActiveIssueId(null);
      notify(`Created project ${input.name}`);
    }
    setShowProjectModal(false);
    setEditingProject(null);
  }

  async function handleSyncGitHubProject(project: Project) {
    if (!project.githubRepo) return;
    setSyncingGh(true);
    try {
      const remoteIssues = await importGitHubIssues(project.githubRepo);
      let importedCount = 0;
      const now = new Date().toISOString();
      setState((prev) => {
        const existingNumbers = new Set(
          prev.issues
            .filter((i) => i.githubRef?.repo === project.githubRepo)
            .map((i) => i.githubRef!.number)
        );
        const added: Issue[] = [];
        let workingIssues = [...prev.issues];
        for (const remote of remoteIssues) {
          if (existingNumbers.has(remote.number)) continue;
          const newId = nextIssueId(workingIssues, project.key);
          const created: Issue = {
            id: newId,
            title: remote.title,
            description: remote.body,
            status: 'todo',
            priority: 'medium',
            projectId: project.id,
            labels: remote.labels.map((l) => l.toLowerCase()),
            parentId: null,
            cycleId: null,
            comments: [],
            activity: [makeActivity(`Imported from ${project.githubRepo}#${remote.number}`)],
            githubRef: {
              repo: project.githubRepo!,
              number: remote.number,
              url: remote.url,
              state: remote.state,
            },
            createdAt: now,
            updatedAt: now,
          };
          added.push(created);
          workingIssues = [created, ...workingIssues];
          importedCount += 1;
        }
        return added.length > 0 ? { ...prev, issues: [...added, ...prev.issues] } : prev;
      });
      notify(
        importedCount > 0
          ? `Imported ${importedCount} open issue(s) from ${project.githubRepo}`
          : `Already up to date with ${project.githubRepo}`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'GitHub sync failed');
    } finally {
      setSyncingGh(false);
    }
  }

  async function handleSyncAllGitHub() {
    const linked = state.projects.filter((p) => Boolean(p.githubRepo));
    if (linked.length === 0) {
      notify('No projects linked to GitHub yet');
      return;
    }
    setSyncingGh(true);
    let totalImported = 0;
    const now = new Date().toISOString();
    try {
      const results = await Promise.all(
        linked.map(async (proj) => ({
          proj,
          remoteIssues: await importGitHubIssues(proj.githubRepo!),
        }))
      );
      setState((prev) => {
        const existingKeys = new Set(
          prev.issues
            .filter((i) => i.githubRef)
            .map((i) => `${i.githubRef!.repo}#${i.githubRef!.number}`)
        );
        const added: Issue[] = [];
        let workingIssues = [...prev.issues];
        for (const { proj, remoteIssues } of results) {
          for (const remote of remoteIssues) {
            const key = `${proj.githubRepo}#${remote.number}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);
            const newId = nextIssueId(workingIssues, proj.key);
            const created: Issue = {
              id: newId,
              title: remote.title,
              description: remote.body,
              status: 'todo',
              priority: 'medium',
              projectId: proj.id,
              labels: remote.labels.map((l) => l.toLowerCase()),
              parentId: null,
              cycleId: null,
              comments: [],
              activity: [makeActivity(`Imported from ${proj.githubRepo}#${remote.number}`)],
              githubRef: {
                repo: proj.githubRepo!,
                number: remote.number,
                url: remote.url,
                state: remote.state,
              },
              createdAt: now,
              updatedAt: now,
            };
            added.push(created);
            workingIssues = [created, ...workingIssues];
            totalImported += 1;
          }
        }
        return added.length > 0 ? { ...prev, issues: [...added, ...prev.issues] } : prev;
      });
      notify(
        totalImported > 0
          ? `Imported ${totalImported} open issue(s) across ${linked.length} repo(s)`
          : `All ${linked.length} linked repo(s) already up to date`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'GitHub sync failed');
    } finally {
      setSyncingGh(false);
    }
  }

  function handleImportRepos(repos: GitHubRepoSummary[]) {
    const existingKeys = new Set(state.projects.map((p) => p.key.toUpperCase()));
    const newProjects: Project[] = repos.map((r, idx) => {
      const repoName = r.nameWithOwner.split('/')[1] || r.nameWithOwner;
      let baseKey =
        repoName
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 3)
          .toUpperCase() || 'PRJ';
      let key = baseKey;
      let suffix = 2;
      while (existingKeys.has(key)) {
        key = `${baseKey.slice(0, 2)}${suffix++}`;
      }
      existingKeys.add(key);
      return {
        id: `proj-${Date.now()}-${idx}`,
        name: repoName,
        key,
        color: PROJECT_COLORS[(state.projects.length + idx) % PROJECT_COLORS.length],
        githubRepo: r.nameWithOwner,
      };
    });
    setState((prev) => ({ ...prev, projects: [...prev.projects, ...newProjects] }));
    setShowImportRepos(false);
    notify(`Imported ${newProjects.length} GitHub repo(s) as projects`);
  }

  function createCycle(input: Omit<Cycle, 'id'>) {
    const newCycle: Cycle = { id: `cycle-${Date.now()}`, ...input };
    setState((prev) => ({
      ...prev,
      cycles: [
        ...(input.status === 'active'
          ? prev.cycles.map((c) =>
              c.status === 'active' ? { ...c, status: 'completed' as const } : c
            )
          : prev.cycles),
        newCycle,
      ],
    }));
    notify(`Created ${newCycle.name}`);
  }

  function activateCycle(cycleId: string) {
    setState((prev) => ({
      ...prev,
      cycles: prev.cycles.map((c) => {
        if (c.id === cycleId) return { ...c, status: 'active' };
        if (c.status === 'active') return { ...c, status: 'completed' };
        return c;
      }),
    }));
  }

  function completeAndRollover(cycleId: string) {
    const current = state.cycles.find((c) => c.id === cycleId);
    if (!current) return;
    const startMs = Date.parse(`${current.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${current.endDate}T00:00:00Z`);
    const durationDays =
      !Number.isNaN(startMs) && !Number.isNaN(endMs)
        ? Math.max(7, Math.round((endMs - startMs) / 86400_000))
        : 14;
    const nextStart = addDaysIso(current.endDate, 1);
    const nextEnd = addDaysIso(nextStart, durationDays);
    const nextCycle: Cycle = {
      id: `cycle-${Date.now()}`,
      name: `Cycle ${state.cycles.length + 1}`,
      startDate: nextStart,
      endDate: nextEnd,
      status: 'active',
    };
    const now = new Date().toISOString();
    let rolledCount = 0;
    setState((prev) => ({
      ...prev,
      cycles: [
        ...prev.cycles.map((c) =>
          c.id === cycleId ? { ...c, status: 'completed' as const } : c
        ),
        nextCycle,
      ],
      issues: prev.issues.map((i) => {
        if (i.cycleId === cycleId && i.status !== 'done' && i.status !== 'canceled') {
          rolledCount += 1;
          return {
            ...i,
            cycleId: nextCycle.id,
            activity: [...i.activity, makeActivity(`Rolled over to ${nextCycle.name}`)],
            updatedAt: now,
          };
        }
        return i;
      }),
    }));
    notify(`Completed ${current.name} · rolled over ${rolledCount} issue(s) to ${nextCycle.name}`);
  }

  function deleteCycle(cycleId: string) {
    setState((prev) => ({
      ...prev,
      cycles: prev.cycles.filter((c) => c.id !== cycleId),
    }));
  }

  function saveCurrentView(name: string) {
    const newView: SavedView = {
      id: `view-${Date.now()}`,
      name,
      filters: { ...filters },
      viewMode,
    };
    setState((prev) => ({ ...prev, savedViews: [...prev.savedViews, newView] }));
    notify(`Saved view "${name}"`);
  }

  function applySavedView(view: SavedView) {
    setScope('all');
    setActiveIssueId(null);
    setFilters({ ...view.filters });
    setViewMode(view.viewMode);
    setShowFilters(true);
  }

  function deleteSavedView(viewId: string) {
    setState((prev) => ({
      ...prev,
      savedViews: prev.savedViews.filter((v) => v.id !== viewId),
    }));
  }

  const activeFilterCount =
    filters.statuses.length +
    filters.priorities.length +
    filters.projectIds.length +
    filters.labels.length +
    (filters.cycleId ? 1 : 0) +
    (filters.hideSubIssues ? 1 : 0);

  const pageTitle = currentProject
    ? currentProject.name
    : viewMode === 'board'
      ? `${activeCycle?.name ?? 'Workspace'} Board`
      : 'Overview Panel';

  const pageSubtitle = currentProject
    ? `${filteredIssues.length} issues${currentProject.githubRepo ? ` · ${currentProject.githubRepo}` : ''}`
    : viewMode === 'board'
      ? `${activeCycle ? `${activeCycle.startDate} – ${activeCycle.endDate} · ` : ''}${filteredIssues.length} scoped issues across ${state.projects.length} projects`
      : `Tracking ${state.projects.length} local projects${activeCycle ? ` · ${activeCycle.name} ends ${activeCycle.endDate}` : ''}`;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="workspace-header">
            <div className="workspace-brand">
              <div className="brand-circle">
                <img src="./logo.png" alt="openLinear" className="brand-logo-img" />
              </div>
              <div style={{ minWidth: 0 }}>
                <p className="brand-title">openLinear</p>
                <p className="brand-subtitle">
                  Solo · {activeCycle?.name ?? 'Local'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="icon-circle-btn"
              onClick={() => setShowPalette(true)}
              title={`Command Palette (Ctrl+K) · ${syncedToDisk ? 'Synced to disk' : 'Local browser cache'}`}
            >
              <Command size={15} />
              <span
                className="sync-indicator"
                style={{ background: syncedToDisk ? '#45DFA4' : '#FFB68C' }}
              />
            </button>
          </div>

          <button
            type="button"
            className="quick-capture-btn"
            onClick={() => {
              setCreateCycleOverride(null);
              setShowCreateIssue(true);
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <PlusCircle size={16} color="#FFB68C" />
              <span>New Issue</span>
            </span>
            <span className="kbd">C</span>
          </button>

          <nav className="nav-section" aria-label="Workspace navigation">
            <div className="nav-section-title">Workspace</div>
            <button
              type="button"
              className={`nav-item ${scope !== 'cycles' && viewMode === 'list' && !activeIssueId ? 'active' : ''}`}
              onClick={() => {
                if (scope === 'cycles') setScope('all');
                setViewMode('list');
                setActiveIssueId(null);
              }}
            >
              <span className="nav-item-left">
                <Inbox size={16} />
                <span>Inbox &amp; Issues</span>
              </span>
              <span className="nav-count">{state.issues.length}</span>
            </button>

            <button
              type="button"
              className={`nav-item ${scope !== 'cycles' && viewMode === 'board' && !activeIssueId ? 'active' : ''}`}
              onClick={() => {
                if (scope === 'cycles') setScope('all');
                setViewMode('board');
                setActiveIssueId(null);
              }}
            >
              <span className="nav-item-left">
                <Kanban size={16} />
                <span>Cycle Board</span>
              </span>
              <span className="nav-count">{telemetry.inProgress + telemetry.todo}</span>
            </button>

            <button
              type="button"
              className={`nav-item ${scope === 'cycles' && !activeIssueId ? 'active' : ''}`}
              onClick={() => {
                setScope('cycles');
                setActiveIssueId(null);
              }}
            >
              <span className="nav-item-left">
                <CalendarRange size={16} />
                <span>Cycles &amp; Roadmap</span>
              </span>
              <span className="nav-count">{state.cycles.length}</span>
            </button>
          </nav>

          {state.savedViews.length > 0 && (
            <nav className="nav-section">
              <div className="nav-section-title">Views</div>
              {state.savedViews.map((view) => (
                <div key={view.id} className="nav-item-row">
                  <button
                    type="button"
                    className="nav-item project-nav-item"
                    style={{ flex: 1 }}
                    onClick={() => applySavedView(view)}
                  >
                    <span className="nav-item-left">
                      <Bookmark size={13} color="#C3C0FF" />
                      <span>{view.name}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nav-delete-btn"
                    title="Delete saved view"
                    onClick={() => deleteSavedView(view.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </nav>
          )}

          <nav className="nav-section">
            <div className="nav-section-title">
              <span>Projects</span>
              <button
                type="button"
                onClick={() => {
                  setEditingProject(null);
                  setShowProjectModal(true);
                }}
                title="Add project"
              >
                <Plus size={14} />
              </button>
            </div>
            {state.projects.map((proj) => (
              <button
                key={proj.id}
                type="button"
                className={`nav-item project-nav-item ${scope === proj.id && !activeIssueId ? 'active' : ''}`}
                onClick={() => {
                  setScope(proj.id);
                  setActiveIssueId(null);
                }}
              >
                <span className="nav-item-left">
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: proj.color,
                      flexShrink: 0,
                    }}
                  />
                  <span>{proj.name}</span>
                </span>
                <span className="nav-count">
                  {state.issues.filter((i) => i.projectId === proj.id).length}
                </span>
              </button>
            ))}
          </nav>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {appVersion ? (
            <div className="sidebar-github-card">
              <div className="sidebar-cycle-top">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: '#45DFA4',
                    }}
                  />
                  <span className="brand-subtitle" style={{ color: 'var(--text-primary)' }}>
                    Android v{appVersion}
                  </span>
                </span>
              </div>
              <div className="sidebar-github-actions">
                <button
                  type="button"
                  className="btn btn-xs"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => window.AndroidUpdater?.checkForUpdate(false)}
                >
                  <RefreshCw size={11} />
                  <span>Check Update</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setShowSyncModal(true)}
                >
                  <Download size={11} />
                  <span>Sync</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="sidebar-github-card">
            <div className="sidebar-cycle-top">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: ghStatus.authenticated ? '#45DFA4' : '#FFB68C',
                  }}
                />
                <span className="brand-subtitle" style={{ color: 'var(--text-primary)' }}>
                  {ghStatus.authenticated
                    ? `@${ghStatus.account || 'github'}`
                    : 'GitHub disconnected'}
                </span>
              </span>
            </div>
            <div className="sidebar-github-actions">
              <button
                type="button"
                className="btn btn-xs"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!ghStatus.authenticated || syncingGh}
                onClick={handleSyncAllGitHub}
                title="Sync open issues across all linked GitHub projects"
              >
                <RefreshCw size={11} className={syncingGh ? 'spin' : ''} />
                <span>{syncingGh ? 'Syncing' : 'Sync All'}</span>
              </button>
              <button
                type="button"
                className="btn btn-xs"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!ghStatus.authenticated}
                onClick={() => setShowImportRepos(true)}
                title="Import repositories from GitHub as projects"
              >
                <Plus size={11} />
                <span>Repos</span>
              </button>
            </div>
          </div>
          )}

          <div className="sidebar-cycle-card">
          <div className="sidebar-cycle-top">
            <span className="sidebar-cycle-label">
              {activeCycle ? activeCycle.name : 'Workspace'}
            </span>
            <span className="nav-count">
              {telemetry.cycleDone}/{telemetry.cycleTotal}
            </span>
          </div>
          <div className="sidebar-cycle-bar">
            <div
              className="sidebar-cycle-fill"
              style={{ width: `${telemetry.cyclePct}%` }}
            />
          </div>
          <div className="sidebar-cycle-foot">{telemetry.cyclePct}% shipped</div>
        </div>
        </div>
      </aside>

      <main className="main-area">
        <div className="workspace-container">
          {updateInfo && (
            <div className="ota-banner">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong style={{ fontSize: 13 }}>
                  {updateInfo.state === 'available' &&
                    `Update available: v${updateInfo.latest} (current v${updateInfo.current})`}
                  {updateInfo.state === 'downloading' &&
                    `Downloading update... ${updateInfo.progress ?? 0}%`}
                  {updateInfo.state === 'permission' &&
                    'Enable "Install unknown apps" for openLinear to apply update'}
                  {updateInfo.state === 'ready' && 'Update downloaded — ready to install'}
                </strong>
                <span className="prop-muted">
                  Your local issues, cycles, and projects stay intact across updates.
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                {updateInfo.state === 'available' && updateInfo.url && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => window.AndroidUpdater?.downloadAndInstall(updateInfo.url!)}
                  >
                    <Download size={12} />
                    <span>Download &amp; Install</span>
                  </button>
                )}
                {updateInfo.state === 'permission' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      onClick={() => window.AndroidUpdater?.openInstallSettings()}
                    >
                      <span>Open Settings</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => window.AndroidUpdater?.retryInstall()}
                    >
                      <span>Retry Install</span>
                    </button>
                  </>
                )}
                {updateInfo.state === 'ready' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => window.AndroidUpdater?.retryInstall()}
                  >
                    <span>Install Now</span>
                  </button>
                )}
              </div>
            </div>
          )}
          {activeIssue ? (
            <IssueDetailView
              issue={activeIssue}
              allIssues={state.issues}
              projects={state.projects}
              cycles={state.cycles}
              allLabels={allLabels}
              onBack={() => setActiveIssueId(null)}
              onSelectIssue={(id) => {
                setSelectedId(id);
                setActiveIssueId(id);
              }}
              onUpdateIssue={recordUpdateIssue}
              onDeleteIssue={deleteIssue}
              onCreateSubIssue={createSubIssue}
              onAddComment={addComment}
              onDeleteComment={deleteComment}
              onCopyBranch={handleCopyBranch}
              onNotify={notify}
            />
          ) : scope === 'cycles' ? (
            <CyclesView
              cycles={state.cycles}
              issues={state.issues}
              projects={state.projects}
              onCreateCycle={createCycle}
              onActivateCycle={activateCycle}
              onCompleteAndRollover={completeAndRollover}
              onDeleteCycle={deleteCycle}
              onSelectIssue={(id) => {
                setSelectedId(id);
                setActiveIssueId(id);
              }}
              onCreateIssueInCycle={(cycleId) => {
                setCreateCycleOverride(cycleId);
                setShowCreateIssue(true);
              }}
            />
          ) : (
            <>
              <header className="page-header">
                <div>
                  <h1 className="page-title">{pageTitle}</h1>
                  <p className="page-subtitle">{pageSubtitle}</p>
                </div>

                <div className="page-actions">
                  {currentProject && (
                    <>
                      {currentProject.githubRepo ? (
                        <button
                          type="button"
                          className="btn"
                          disabled={syncingGh}
                          onClick={() => handleSyncGitHubProject(currentProject)}
                          title={`Import open issues from ${currentProject.githubRepo}`}
                        >
                          <RefreshCw size={15} className={syncingGh ? 'spin' : ''} />
                          <span>{syncingGh ? 'Syncing...' : 'Sync GitHub'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            setEditingProject(currentProject);
                            setShowProjectModal(true);
                          }}
                        >
                          <GitBranch size={15} />
                          <span>Link GitHub</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        title="Project settings"
                        onClick={() => {
                          setEditingProject(currentProject);
                          setShowProjectModal(true);
                        }}
                      >
                        <Settings size={15} />
                      </button>
                    </>
                  )}

                  {!currentProject &&
                    ghStatus.authenticated &&
                    state.projects.some((p) => Boolean(p.githubRepo)) && (
                      <button
                        type="button"
                        className="btn"
                        disabled={syncingGh}
                        onClick={handleSyncAllGitHub}
                        title="Sync open issues across all linked GitHub projects"
                      >
                        <RefreshCw size={15} className={syncingGh ? 'spin' : ''} />
                        <span>{syncingGh ? 'Syncing...' : 'Sync GitHub'}</span>
                      </button>
                    )}

                  <button
                    type="button"
                    className={`btn ${showFilters || hasActiveFilters(filters) ? 'btn-active' : ''}`}
                    onClick={() => setShowFilters((v) => !v)}
                    title="Toggle Filters (F)"
                  >
                    <Filter size={15} />
                    <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setCreateCycleOverride(null);
                      setShowCreateIssue(true);
                    }}
                  >
                    <span>Create Issue</span>
                  </button>
                </div>
              </header>

              <div className="mobile-project-strip" aria-label="Projects and Views">
                <button
                  type="button"
                  className={`mobile-project-pill ${scope === 'all' ? 'active' : ''}`}
                  onClick={() => setScope('all')}
                >
                  All
                </button>
                {state.projects.map((proj) => (
                  <button
                    key={`mob-${proj.id}`}
                    type="button"
                    className={`mobile-project-pill ${scope === proj.id ? 'active' : ''}`}
                    onClick={() => setScope(proj.id)}
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: proj.color,
                        flexShrink: 0,
                      }}
                    />
                    <span>{proj.name}</span>
                  </button>
                ))}
                {state.savedViews.map((view) => (
                  <button
                    key={`mob-v-${view.id}`}
                    type="button"
                    className="mobile-project-pill"
                    onClick={() => applySavedView(view)}
                  >
                    <Bookmark size={11} color="#C3C0FF" />
                    <span>{view.name}</span>
                  </button>
                ))}
              </div>

              {viewMode === 'list' && (
                <section className="hero-grid" aria-label="Cycle telemetry and active focus">
                  <div className="folder-card-wrap">
                    <div className="folder-tab-lip">
                      <span className="folder-tab-dot" />
                      <span className="folder-tab-label">
                        {activeCycle ? `${activeCycle.name} Telemetry` : 'Workspace Telemetry'}
                      </span>
                    </div>
                    <article className="folder-card-body">
                      <div className="telemetry-kpi-grid">
                        <div className="telemetry-kpi">
                          <span className="telemetry-label">Ship Velocity</span>
                          <span className="telemetry-value">{telemetry.velocityPct}%</span>
                        </div>
                        <div className="telemetry-kpi">
                          <span className="telemetry-label">In Progress</span>
                          <span className="telemetry-value copper">{telemetry.inProgress}</span>
                        </div>
                        <div className="telemetry-kpi">
                          <span className="telemetry-label">Shipped Issues</span>
                          <span className="telemetry-value emerald">{telemetry.done}</span>
                        </div>
                      </div>

                      <div className="telemetry-footer">
                        <div className="telemetry-pills">
                          <span className="telemetry-stat">
                            <Zap size={14} color="#C3C0FF" />
                            <span>{telemetry.inProgress} active</span>
                          </span>
                          <span className="telemetry-stat">
                            <AlertCircle size={14} color="#FFB68C" />
                            <span>{telemetry.urgent} urgent</span>
                          </span>
                          <span className="telemetry-stat">
                            <CheckCircle2 size={14} color="#45DFA4" />
                            <span>{telemetry.done} shipped</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          className="telemetry-link"
                          onClick={() => setScope('cycles')}
                        >
                          View Roadmap
                        </button>
                      </div>
                    </article>
                  </div>

                  {focusIssue ? (
                    <button
                      type="button"
                      className="contrast-focus-card"
                      onClick={() => {
                        setSelectedId(focusIssue.id);
                        setActiveIssueId(focusIssue.id);
                      }}
                    >
                      <div className="contrast-card-top">
                        <span className="contrast-eyebrow">Up Next Focus</span>
                        <span className="contrast-id">{focusIssue.id}</span>
                      </div>
                      <div>
                        <h2 className="contrast-title">{focusIssue.title}</h2>
                        <p className="contrast-meta">
                          {projectMap.get(focusIssue.projectId)?.name ?? 'Project'} ·{' '}
                          {STATUS_META[focusIssue.status].label}
                        </p>
                      </div>
                      <div className="contrast-card-foot">
                        <span className="contrast-priority">
                          {PRIORITY_META[focusIssue.priority].label}
                        </span>
                        <ArrowRight size={17} color="#111113" />
                      </div>
                    </button>
                  ) : (
                    <div className="contrast-focus-card">
                      <div className="contrast-card-top">
                        <span className="contrast-eyebrow">Up Next Focus</span>
                        <span className="contrast-id">CLEAR</span>
                      </div>
                      <div>
                        <h2 className="contrast-title">All open issues shipped</h2>
                        <p className="contrast-meta">Press C to capture the next task.</p>
                      </div>
                      <div className="contrast-card-foot">
                        <span className="contrast-priority">Ready</span>
                        <ArrowRight size={17} color="#111113" />
                      </div>
                    </div>
                  )}
                </section>
              )}

              <div className="queue-toolbar">
                {viewMode === 'list' && !currentProject ? (
                  <div className="segmented-tabs" role="tablist" aria-label="Issue filters">
                    {[
                      { id: 'all', label: `All (${state.issues.length})` },
                      {
                        id: 'active',
                        label: `In Progress (${state.issues.filter((i) => i.status === 'in_progress').length})`,
                      },
                      {
                        id: 'urgent',
                        label: `Urgent (${state.issues.filter((i) => i.priority === 'urgent' && i.status !== 'done' && i.status !== 'canceled').length})`,
                      },
                      {
                        id: 'todo',
                        label: `Todo (${state.issues.filter((i) => i.status === 'todo').length})`,
                      },
                      {
                        id: 'backlog',
                        label: `Backlog (${state.issues.filter((i) => i.status === 'backlog').length})`,
                      },
                      {
                        id: 'done',
                        label: `Done (${state.issues.filter((i) => i.status === 'done').length})`,
                      },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={scope === tab.id}
                        className={`segmented-tab ${scope === tab.id ? 'active' : ''}`}
                        onClick={() => setScope(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="board-card-meta">
                    {currentProject ? (
                      <button
                        type="button"
                        className="telemetry-link"
                        onClick={() => setScope('all')}
                      >
                        ← All workspace issues
                      </button>
                    ) : (
                      <span>Drag cards across columns · Press V for List</span>
                    )}
                  </div>
                )}

                <div className="queue-toolbar-right">
                  <div className="search-box">
                    <Search size={14} color="#918FA1" />
                    <input
                      ref={searchInputRef}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter issues... (/)"
                    />
                  </div>
                  <span className="kbd" title="Navigate / Status">
                    J/K · 1-5
                  </span>
                </div>
              </div>

              {showFilters && (
                <FilterBar
                  filters={filters}
                  projects={state.projects}
                  cycles={state.cycles}
                  allLabels={allLabels}
                  onChange={setFilters}
                  onSaveView={saveCurrentView}
                />
              )}

              {viewMode === 'list' ? (
                filteredIssues.length === 0 ? (
                  <div className="empty-state">
                    No issues match this view. Press <span className="kbd">C</span> to create one.
                  </div>
                ) : (
                  <div className="issue-list">
                    {flatVisibleIds.map((id) => {
                      const issue = issueMap.get(id);
                      if (!issue) return null;
                      const proj = projectMap.get(issue.projectId);
                      const subStats = subIssueStats.get(issue.id);
                      return (
                        <div
                          key={issue.id}
                          className={`issue-row ${selectedId === issue.id ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedId(issue.id);
                            setActiveIssueId(issue.id);
                          }}
                        >
                          <div className="issue-row-left">
                            <StatusIcon status={issue.status} />
                            <span className="issue-id">{issue.id}</span>
                            {issue.parentId && (
                              <span className="parent-ref-tag">↳ {issue.parentId}</span>
                            )}
                            <span
                              className={`issue-title ${issue.status === 'done' ? 'issue-title-done' : ''}`}
                            >
                              {issue.title}
                            </span>
                          </div>
                          <div className="issue-row-right">
                            {subStats && (
                              <span className="pill tabular-nums">
                                {subStats.done}/{subStats.total} sub
                              </span>
                            )}
                            {issue.githubRef && (
                              <span className="pill tabular-nums">#{issue.githubRef.number}</span>
                            )}
                            {proj && (
                              <span className="pill pill-indigo">{proj.name}</span>
                            )}
                            {issue.status === 'done' ? (
                              <span className="pill pill-emerald">Shipped</span>
                            ) : issue.priority === 'urgent' ? (
                              <span className="pill pill-copper">Urgent</span>
                            ) : (
                              <span className="pill">{PRIORITY_META[issue.priority].label}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="board-grid">
                  {(['backlog', 'todo', 'in_progress', 'done'] as IssueStatus[]).map((status) => {
                    const colItems = filteredIssues.filter((i) => i.status === status);
                    return (
                      <div
                        key={status}
                        className={`board-col ${dragOverCol === status ? 'drag-over' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverCol(status);
                        }}
                        onDragLeave={() => setDragOverCol(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          const id = e.dataTransfer.getData('text/plain');
                          if (id) {
                            recordUpdateIssue(
                              id,
                              { status },
                              `Moved to ${STATUS_META[status].label}`
                            );
                          }
                          setDragOverCol(null);
                        }}
                      >
                        <div className="board-col-header">
                          <div className="board-col-title">
                            <StatusIcon status={status} size={16} />
                            <span>{STATUS_META[status].label}</span>
                          </div>
                          <span className="badge-numeric">{colItems.length}</span>
                        </div>

                        {colItems.map((issue, idx) => {
                          const proj = projectMap.get(issue.projectId);
                          const subStats = subIssueStats.get(issue.id);
                          const isContrast = status === 'in_progress' && idx === 0;
                          return (
                            <div
                              key={issue.id}
                              className={`board-card ${isContrast ? 'board-card-contrast' : ''}`}
                              draggable
                              onDragStart={(e) => e.dataTransfer.setData('text/plain', issue.id)}
                              onClick={() => {
                                setSelectedId(issue.id);
                                setActiveIssueId(issue.id);
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                }}
                              >
                                <span className="issue-id">{issue.id}</span>
                                {isContrast ? (
                                  <span className="contrast-priority">Active Focus</span>
                                ) : issue.priority === 'urgent' ? (
                                  <span className="pill pill-copper">Urgent</span>
                                ) : (
                                  <PriorityDot priority={issue.priority} />
                                )}
                              </div>
                              <div className="board-card-title">{issue.title}</div>
                              <div className="board-card-foot">
                                <span className="board-card-meta">{proj?.name ?? 'Project'}</span>
                                <span className="board-card-meta tabular-nums">
                                  {subStats
                                    ? `${subStats.done}/${subStats.total} sub`
                                    : issue.githubRef
                                      ? `#${issue.githubRef.number}`
                                      : PRIORITY_META[issue.priority].label}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {showCreateIssue && (
        <CreateIssueModal
          projects={state.projects}
          cycles={state.cycles}
          allIssues={state.issues}
          defaultProjectId={
            scope.startsWith('proj-') ? scope : state.projects[0]?.id ?? 'proj-1'
          }
          defaultCycleId={createCycleOverride ?? activeCycle?.id ?? null}
          onClose={() => {
            setShowCreateIssue(false);
            setCreateCycleOverride(null);
          }}
          onCreate={createIssue}
        />
      )}

      {showProjectModal && (
        <CreateProjectModal
          initialProject={editingProject}
          onClose={() => {
            setShowProjectModal(false);
            setEditingProject(null);
          }}
          onSave={saveProject}
        />
      )}

      {showImportRepos && (
        <ImportReposModal
          existingRepos={state.projects
            .map((p) => p.githubRepo)
            .filter((r): r is string => Boolean(r))}
          onClose={() => setShowImportRepos(false)}
          onImportRepos={handleImportRepos}
        />
      )}

      {showSyncModal && (
        <SyncModal
          useDesktopServer={!appVersion}
          syncing={syncingGist}
          onClose={() => setShowSyncModal(false)}
          onSyncGist={handleSyncGist}
          onImportJson={() => importInputRef.current?.click()}
          onExportJson={handleExportJson}
        />
      )}

      {showPalette && (
        <CommandPalette
          issues={state.issues}
          projects={state.projects}
          savedViews={state.savedViews}
          selectedIssue={activeIssue ?? (selectedId ? issueMap.get(selectedId) ?? null : null)}
          onClose={() => setShowPalette(false)}
          onCreateIssue={() => {
            setCreateCycleOverride(null);
            setShowCreateIssue(true);
          }}
          onToggleViewMode={() => setViewMode((m) => (m === 'list' ? 'board' : 'list'))}
          onToggleFilters={() => setShowFilters((v) => !v)}
          onOpenCycles={() => {
            setScope('cycles');
            setActiveIssueId(null);
          }}
          onOpenImportRepos={() => setShowImportRepos(true)}
          onOpenSync={() => setShowSyncModal(true)}
          onExportJson={handleExportJson}
          onSelectScope={(nextScope) => {
            setScope(nextScope);
            setActiveIssueId(null);
          }}
          onSelectSavedView={applySavedView}
          onOpenIssue={(id) => {
            setSelectedId(id);
            setActiveIssueId(id);
          }}
          onCopyBranch={(issue) => handleCopyBranch(issue, false)}
        />
      )}

      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportFileChange}
      />

      {toast && <div className="toast-banner">{toast}</div>}

      <nav className="mobile-dock" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-dock-btn ${scope !== 'cycles' && viewMode === 'list' && !activeIssueId ? 'active' : ''}`}
          aria-label="Inbox & Issues"
          onClick={() => {
            if (scope === 'cycles') setScope('all');
            setViewMode('list');
            setActiveIssueId(null);
          }}
        >
          <Inbox size={19} />
        </button>
        <button
          type="button"
          className={`mobile-dock-btn ${scope !== 'cycles' && viewMode === 'board' && !activeIssueId ? 'active' : ''}`}
          aria-label="Cycle Board"
          onClick={() => {
            if (scope === 'cycles') setScope('all');
            setViewMode('board');
            setActiveIssueId(null);
          }}
        >
          <Kanban size={19} />
        </button>
        <button
          type="button"
          className={`mobile-dock-btn ${scope === 'cycles' && !activeIssueId ? 'active' : ''}`}
          aria-label="Cycles & Roadmap"
          onClick={() => {
            setScope('cycles');
            setActiveIssueId(null);
          }}
        >
          <CalendarRange size={19} />
        </button>
        <button
          type="button"
          className="mobile-dock-btn mobile-dock-create"
          aria-label="New Issue"
          onClick={() => {
            setCreateCycleOverride(null);
            setShowCreateIssue(true);
          }}
        >
          <Plus size={20} />
        </button>
      </nav>
    </div>
  );
}

export default App;
