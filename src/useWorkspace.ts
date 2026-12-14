import { useCallback, useEffect, useRef, useState } from 'react';
import { PROJECT_COLORS } from './components/Modals';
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
  type ImportedGitHubIssue,
  type SyncConfig,
} from './store';
import type {
  ActivityEntry,
  AppState,
  Cycle,
  FilterCriteria,
  Issue,
  IssuePriority,
  IssueStatus,
  Project,
  SavedView,
  ViewMode,
} from './types';
import { addDaysIso, nextIssueId } from './utils/git';

function makeActivity(message: string): ActivityEntry {
  return {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    message,
    createdAt: new Date().toISOString(),
  };
}

function mergeImportedGitHubIssues(
  prevIssues: Issue[],
  entries: Array<{ project: Project; remoteIssues: ImportedGitHubIssue[] }>
): { nextIssues: Issue[]; importedCount: number } {
  const now = new Date().toISOString();
  const existingKeys = new Set(
    prevIssues
      .filter((i) => i.githubRef)
      .map((i) => `${i.githubRef!.repo}#${i.githubRef!.number}`)
  );
  const added: Issue[] = [];
  let working = [...prevIssues];

  for (const { project, remoteIssues } of entries) {
    if (!project.githubRepo) continue;
    for (const remote of remoteIssues) {
      const key = `${project.githubRepo}#${remote.number}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      const created: Issue = {
        id: nextIssueId(working, project.key),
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
          repo: project.githubRepo,
          number: remote.number,
          url: remote.url,
          state: remote.state,
        },
        createdAt: now,
        updatedAt: now,
      };
      added.push(created);
      working = [created, ...working];
    }
  }

  return {
    nextIssues: added.length > 0 ? [...added, ...prevIssues] : prevIssues,
    importedCount: added.length,
  };
}

export function useWorkspace(notify: (msg: string) => void, isAndroidApp: boolean) {
  const [state, setState] = useState<AppState>({
    projects: [],
    issues: [],
    cycles: [],
    savedViews: [],
    deletedIds: {},
  });
  const [loaded, setLoaded] = useState(false);
  const [syncedToDisk, setSyncedToDisk] = useState(false);
  const [syncingGh, setSyncingGh] = useState(false);
  const [syncingGist, setSyncingGist] = useState(false);
  const [ghStatus, setGhStatus] = useState<GitHubStatus>({ available: false, authenticated: false });

  // Prevent overwriting disk with fallback starter data if initial server load returned 500
  const allowPersistRef = useRef(true);
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  useEffect(() => {
    const disconnect = connectLifecycleStream();
    loadState().then(({ state: initial, syncedToDisk: synced, loadFailed }) => {
      allowPersistRef.current = !loadFailed;
      if (loadFailed) {
        notify('Disk read failed — autosave paused to protect data/openlinear.json');
      }
      stateRef.current = initial;
      setState(initial);
      setSyncedToDisk(synced);
      setLoaded(true);
    });
    fetchGitHubStatus().then(setGhStatus);
    return () => disconnect();
  }, [notify]);

  useEffect(() => {
    if (!loaded || !allowPersistRef.current) return;
    const timer = setTimeout(() => {
      saveState(state).then((ok) => setSyncedToDisk(ok));
    }, 150);
    return () => clearTimeout(timer);
  }, [state, loaded]);

  const mutateState = useCallback((updater: (prev: AppState) => AppState) => {
    allowPersistRef.current = true;
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  const recordUpdateIssue = useCallback(
    (id: string, patch: Partial<Issue>, activityMsg?: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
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
    [mutateState]
  );

  const createIssue = useCallback(
    (input: {
      title: string;
      description: string;
      status: IssueStatus;
      priority: IssuePriority;
      projectId: string;
      cycleId: string | null;
      parentId: string | null;
      labels: string[];
    }): string => {
      const current = stateRef.current;
      const project =
        current.projects.find((p) => p.id === input.projectId) ?? current.projects[0];
      const now = new Date().toISOString();
      const newId = nextIssueId(current.issues, project?.key ?? 'LIN');
      const newIssue: Issue = {
        id: newId,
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
      mutateState((prev) => ({ ...prev, issues: [newIssue, ...prev.issues] }));
      return newId;
    },
    [mutateState]
  );

  const createSubIssue = useCallback(
    (parent: Issue, title: string) => {
      const current = stateRef.current;
      const project = current.projects.find((p) => p.id === parent.projectId) ?? current.projects[0];
      const now = new Date().toISOString();
      const child: Issue = {
        id: nextIssueId(current.issues, project?.key ?? 'LIN'),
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
      mutateState((prev) => ({
        ...prev,
        issues: prev.issues
          .map((i) =>
            i.id === parent.id
              ? {
                  ...i,
                  activity: [...i.activity, makeActivity(`Added sub-issue ${child.id}`)],
                  updatedAt: now,
                }
              : i
          )
          .concat(child),
      }));
    },
    [mutateState]
  );

  const deleteIssue = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        deletedIds: { ...(prev.deletedIds ?? {}), [id]: now },
        issues: prev.issues
          .filter((i) => i.id !== id)
          .map((i) => (i.parentId === id ? { ...i, parentId: null, updatedAt: now } : i)),
      }));
    },
    [mutateState]
  );

  const addComment = useCallback(
    (issueId: string, body: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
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
    },
    [mutateState]
  );

  const deleteComment = useCallback(
    (issueId: string, commentId: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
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
    },
    [mutateState]
  );

  const saveProject = useCallback(
    (
      editingProject: Project | null,
      input: { name: string; key: string; color: string; githubRepo?: string }
    ): string | null => {
      if (editingProject) {
        mutateState((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === editingProject.id ? { ...p, ...input } : p
          ),
        }));
        notify(`Updated ${input.name}`);
        return null;
      }
      const newProj: Project = { id: `proj-${Date.now()}`, ...input };
      mutateState((prev) => ({ ...prev, projects: [...prev.projects, newProj] }));
      notify(`Created project ${input.name}`);
      return newProj.id;
    },
    [mutateState, notify]
  );

  const syncProjectsFromGitHub = useCallback(
    async (targets: Project[]) => {
      const linked = targets.filter((p) => Boolean(p.githubRepo));
      if (linked.length === 0) {
        notify('No projects linked to GitHub yet');
        return;
      }
      setSyncingGh(true);
      try {
        const entries = await Promise.all(
          linked.map(async (project) => ({
            project,
            remoteIssues: await importGitHubIssues(project.githubRepo!),
          }))
        );
        let importedCount = 0;
        mutateState((prev) => {
          const res = mergeImportedGitHubIssues(prev.issues, entries);
          importedCount = res.importedCount;
          return importedCount > 0 ? { ...prev, issues: res.nextIssues } : prev;
        });
        const label = linked.length === 1 ? linked[0].githubRepo! : `${linked.length} repo(s)`;
        notify(
          importedCount > 0
            ? `Imported ${importedCount} open issue(s) from ${label}`
            : `Already up to date with ${label}`
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'GitHub sync failed');
      } finally {
        setSyncingGh(false);
      }
    },
    [mutateState, notify]
  );

  const importRepos = useCallback(
    (repos: GitHubRepoSummary[]) => {
      const existingKeys = new Set(state.projects.map((p) => p.key.toUpperCase()));
      const newProjects: Project[] = repos.map((r, idx) => {
        const repoName = r.nameWithOwner.split('/')[1] || r.nameWithOwner;
        const baseKey =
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
      mutateState((prev) => ({ ...prev, projects: [...prev.projects, ...newProjects] }));
      notify(`Imported ${newProjects.length} GitHub repo(s) as projects`);
    },
    [state.projects, mutateState, notify]
  );

  const createCycle = useCallback(
    (input: Omit<Cycle, 'id'>) => {
      const now = new Date().toISOString();
      const newCycle: Cycle = { id: `cycle-${Date.now()}`, ...input, updatedAt: now };
      mutateState((prev) => ({
        ...prev,
        cycles: [
          ...(input.status === 'active'
            ? prev.cycles.map((c) =>
                c.status === 'active'
                  ? { ...c, status: 'completed' as const, updatedAt: now }
                  : c
              )
            : prev.cycles),
          newCycle,
        ],
      }));
      notify(`Created ${newCycle.name}`);
    },
    [mutateState, notify]
  );

  const activateCycle = useCallback(
    (cycleId: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        cycles: prev.cycles.map((c) => {
          if (c.id === cycleId) return { ...c, status: 'active', updatedAt: now };
          if (c.status === 'active') return { ...c, status: 'completed', updatedAt: now };
          return c;
        }),
      }));
    },
    [mutateState]
  );

  const completeAndRollover = useCallback(
    (cycleId: string) => {
      const current = stateRef.current.cycles.find((c) => c.id === cycleId);
      if (!current) return;
      const startMs = Date.parse(`${current.startDate}T00:00:00Z`);
      const endMs = Date.parse(`${current.endDate}T00:00:00Z`);
      const durationDays =
        !Number.isNaN(startMs) && !Number.isNaN(endMs)
          ? Math.max(7, Math.round((endMs - startMs) / 86400_000))
          : 14;
      const nextStart = addDaysIso(current.endDate, 1);
      const nextEnd = addDaysIso(nextStart, durationDays);
      const now = new Date().toISOString();
      const nextCycle: Cycle = {
        id: `cycle-${Date.now()}`,
        name: `Cycle ${stateRef.current.cycles.length + 1}`,
        startDate: nextStart,
        endDate: nextEnd,
        status: 'active',
        updatedAt: now,
      };
      let rolledCount = 0;
      mutateState((prev) => ({
        ...prev,
        cycles: [
          ...prev.cycles.map((c) =>
            c.id === cycleId ? { ...c, status: 'completed' as const, updatedAt: now } : c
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
    },
    [mutateState, notify]
  );

  const deleteCycle = useCallback(
    (cycleId: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        deletedIds: { ...(prev.deletedIds ?? {}), [cycleId]: now },
        cycles: prev.cycles.filter((c) => c.id !== cycleId),
        issues: prev.issues.map((i) =>
          i.cycleId === cycleId ? { ...i, cycleId: null, updatedAt: now } : i
        ),
      }));
    },
    [mutateState]
  );

  const saveCurrentView = useCallback(
    (name: string, filters: FilterCriteria, viewMode: ViewMode) => {
      const newView: SavedView = {
        id: `view-${Date.now()}`,
        name,
        filters: { ...filters },
        viewMode,
      };
      mutateState((prev) => ({ ...prev, savedViews: [...prev.savedViews, newView] }));
      notify(`Saved view "${name}"`);
    },
    [mutateState, notify]
  );

  const deleteSavedView = useCallback(
    (viewId: string) => {
      const now = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        deletedIds: { ...(prev.deletedIds ?? {}), [viewId]: now },
        savedViews: prev.savedViews.filter((v) => v.id !== viewId),
      }));
    },
    [mutateState]
  );

  const importJsonText = useCallback(
    (text: string): boolean => {
      try {
        const parsed = normalizeState(JSON.parse(text) as Partial<AppState>);
        mutateState((prev) => mergeStates(prev, parsed));
        notify(`Imported & merged ${parsed.issues.length} issue(s)`);
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Invalid JSON backup file');
        return false;
      }
    },
    [mutateState, notify]
  );

  const exportJson = useCallback(() => {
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

  const syncGist = useCallback(
    async (cfg: SyncConfig) => {
      setSyncingGist(true);
      try {
        const { merged, gistId } = await syncWithGist(state, cfg, !isAndroidApp);
        saveSyncConfig({ ...cfg, gistId });
        mutateState(() => merged);
        notify(`Synced with Gist ${gistId.slice(0, 8)}...`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gist sync failed');
      } finally {
        setSyncingGist(false);
      }
    },
    [state, isAndroidApp, mutateState, notify]
  );

  return {
    state,
    syncedToDisk,
    syncingGh,
    syncingGist,
    ghStatus,
    recordUpdateIssue,
    createIssue,
    createSubIssue,
    deleteIssue,
    addComment,
    deleteComment,
    saveProject,
    syncProjectsFromGitHub,
    importRepos,
    createCycle,
    activateCycle,
    completeAndRollover,
    deleteCycle,
    saveCurrentView,
    deleteSavedView,
    importJsonText,
    exportJson,
    syncGist,
  };
}
