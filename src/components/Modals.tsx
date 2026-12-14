import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Filter,
  GitBranch,
  IterationCcw,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  fetchGitHubRepos,
  readSyncConfig,
  saveSyncConfig,
  type GitHubRepoSummary,
  type SyncConfig,
} from '../store';
import type {
  Cycle,
  Issue,
  IssuePriority,
  IssueStatus,
  Project,
  SavedView,
} from '../types';
import { StatusIcon } from './Icons';

export function CreateIssueModal({
  projects,
  cycles,
  allIssues,
  defaultProjectId,
  defaultCycleId,
  defaultParentId,
  onClose,
  onCreate,
}: {
  projects: Project[];
  cycles: Cycle[];
  allIssues: Issue[];
  defaultProjectId: string;
  defaultCycleId: string | null;
  defaultParentId?: string | null;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    description: string;
    status: IssueStatus;
    priority: IssuePriority;
    projectId: string;
    cycleId: string | null;
    parentId: string | null;
    labels: string[];
  }) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<IssueStatus>('todo');
  const [priority, setPriority] = useState<IssuePriority>('medium');
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [cycleId, setCycleId] = useState<string>(defaultCycleId ?? '');
  const [parentId, setParentId] = useState<string>(defaultParentId ?? '');
  const [labelsText, setLabelsText] = useState('');

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!title.trim()) return;
    const labels = labelsText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    onCreate({
      title,
      description,
      status,
      priority,
      projectId,
      cycleId: cycleId || null,
      parentId: parentId || null,
      labels,
    });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div className="modal-header">
          <span style={{ fontWeight: 600 }}>New Issue</span>
          <button type="button" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <input
            autoFocus
            className="input"
            placeholder="Issue title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="textarea"
            placeholder="Add Markdown description..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="form-row">
            <select
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value as IssueStatus)}
            >
              <option value="backlog">Backlog</option>
              <option value="todo">Todo</option>
              <option value="in_progress">In Progress</option>
              <option value="done">Done</option>
              <option value="canceled">Canceled</option>
            </select>
            <select
              className="select"
              value={priority}
              onChange={(e) => setPriority(e.target.value as IssuePriority)}
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="none">No priority</option>
            </select>
            <select
              className="select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row-2">
            <select
              className="select"
              value={cycleId}
              onChange={(e) => setCycleId(e.target.value)}
            >
              <option value="">No cycle</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
            <select
              className="select"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
            >
              <option value="">No parent issue</option>
              {allIssues.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.id} · {i.title.slice(0, 32)}
                </option>
              ))}
            </select>
          </div>
          <input
            className="input"
            placeholder="Labels (comma-separated, e.g. bug, ui)"
            value={labelsText}
            onChange={(e) => setLabelsText(e.target.value)}
          />
        </div>
        <div className="modal-footer">
          <span style={{ fontSize: 11, color: '#62656e' }}>
            <span className="kbd">Ctrl+Enter</span> to create
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Create Issue
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export const PROJECT_COLORS = ['#5E6AD2', '#26B5CE', '#E5484D', '#46A758', '#FFB224', '#EC4899'];

export function CreateProjectModal({
  initialProject,
  onClose,
  onSave,
}: {
  initialProject?: Project | null;
  onClose: () => void;
  onSave: (input: { name: string; key: string; color: string; githubRepo?: string }) => void;
}) {
  const [name, setName] = useState(initialProject?.name ?? '');
  const [key, setKey] = useState(initialProject?.key ?? '');
  const [keyEdited, setKeyEdited] = useState(Boolean(initialProject));
  const [color, setColor] = useState(initialProject?.color ?? PROJECT_COLORS[0]);
  const [githubRepo, setGithubRepo] = useState(initialProject?.githubRepo ?? '');
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [repoLoadError, setRepoLoadError] = useState(false);

  useEffect(() => {
    fetchGitHubRepos()
      .then((list) => setRepos(list))
      .catch(() => setRepoLoadError(true));
  }, []);

  function handleNameChange(val: string) {
    setName(val);
    if (!keyEdited) {
      const derived =
        val
          .trim()
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 3)
          .toUpperCase() || '';
      setKey(derived);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      key: (key.trim() || 'PRJ').toUpperCase(),
      color,
      githubRepo: githubRepo.trim() || undefined,
    });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <span style={{ fontWeight: 600 }}>
            {initialProject ? `Project Settings · ${initialProject.name}` : 'New Project'}
          </span>
          <button type="button" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="form-row-2">
            <input
              autoFocus
              className="input"
              placeholder="Project name (e.g. Streaker)"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
            />
            <input
              className="input"
              placeholder="Key (e.g. STR)"
              maxLength={6}
              value={key}
              onChange={(e) => {
                setKeyEdited(true);
                setKey(e.target.value.toUpperCase());
              }}
            />
          </div>

          <div>
            <label className="prop-label" style={{ display: 'block', marginBottom: 6 }}>
              Color
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: c,
                    border: color === c ? '2px solid #fff' : '2px solid transparent',
                  }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="prop-label" style={{ display: 'block', marginBottom: 6 }}>
              GitHub Repository (optional · uses gh CLI)
            </label>
            {repos.length > 0 ? (
              <select
                className="select"
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
              >
                <option value="">None</option>
                {repos.map((r) => (
                  <option key={r.nameWithOwner} value={r.nameWithOwner}>
                    {r.nameWithOwner} {r.isPrivate ? '(private)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="input"
                placeholder={
                  repoLoadError
                    ? 'owner/repo (e.g. user/Streaker)'
                    : 'Loading GitHub repos or type owner/repo...'
                }
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
              />
            )}
          </div>
        </div>
        <div className="modal-footer">
          <span style={{ fontSize: 11, color: '#62656e' }}>Saved locally to openlinear.json</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              {initialProject ? 'Save Project' : 'Create Project'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function ImportReposModal({
  existingRepos,
  onClose,
  onImportRepos,
}: {
  existingRepos: string[];
  onClose: () => void;
  onImportRepos: (repos: GitHubRepoSummary[]) => void;
}) {
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetchGitHubRepos()
      .then((list) => {
        setRepos(list);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load repositories');
        setLoading(false);
      });
  }, []);

  const linkedSet = new Set(existingRepos.map((r) => r.toLowerCase()));
  const q = query.trim().toLowerCase();
  const visible = repos.filter((r) => !q || r.nameWithOwner.toLowerCase().includes(q));

  function toggle(nameWithOwner: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(nameWithOwner)) next.delete(nameWithOwner);
      else next.add(nameWithOwner);
      return next;
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = repos.filter((r) => selected.has(r.nameWithOwner));
    if (chosen.length === 0) return;
    onImportRepos(chosen);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <span style={{ fontWeight: 600 }}>Import GitHub Repositories</span>
          <button type="button" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <input
            autoFocus
            className="input"
            placeholder="Filter repositories..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {loading ? (
            <div className="prop-muted">Loading repositories from gh CLI...</div>
          ) : error ? (
            <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{error}</div>
          ) : (
            <div className="palette-list" style={{ maxHeight: 280, padding: 0 }}>
              {visible.map((repo) => {
                const isLinked = linkedSet.has(repo.nameWithOwner.toLowerCase());
                const isChecked = selected.has(repo.nameWithOwner);
                return (
                  <label
                    key={repo.nameWithOwner}
                    className="palette-item"
                    style={{ cursor: isLinked ? 'default' : 'pointer', opacity: isLinked ? 0.6 : 1 }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="checkbox"
                        disabled={isLinked}
                        checked={isLinked || isChecked}
                        onChange={() => !isLinked && toggle(repo.nameWithOwner)}
                      />
                      <span>{repo.nameWithOwner}</span>
                    </span>
                    <span className="pill">
                      {isLinked ? 'Linked' : repo.isPrivate ? 'Private' : 'Public'}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <span className="prop-muted">{selected.size} selected</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={selected.size === 0}>
              Import Selected
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function SyncModal({
  useDesktopServer,
  syncing,
  onClose,
  onSyncGist,
  onImportJson,
  onExportJson,
}: {
  useDesktopServer: boolean;
  syncing: boolean;
  onClose: () => void;
  onSyncGist: (cfg: SyncConfig) => void;
  onImportJson: () => void;
  onExportJson: () => void;
}) {
  const initial = readSyncConfig();
  const [gistId, setGistId] = useState(initial.gistId);
  const [token, setToken] = useState(initial.token ?? '');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cfg: SyncConfig = { gistId: gistId.trim(), token: token.trim() };
    saveSyncConfig(cfg);
    onSyncGist(cfg);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <span style={{ fontWeight: 600 }}>Sync &amp; Backup</span>
          <button type="button" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={onImportJson}>
              <Upload size={14} />
              <span>Import JSON</span>
            </button>
            <button type="button" className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={onExportJson}>
              <Download size={14} />
              <span>Export JSON</span>
            </button>
          </div>

          <div className="prop-group" style={{ marginTop: 4 }}>
            <label className="prop-label">Secret GitHub Gist ID (leave empty on PC to create)</label>
            <input
              className="input"
              placeholder="e.g. a1b2c3d4e5f6..."
              value={gistId}
              onChange={(e) => setGistId(e.target.value)}
            />
          </div>

          {!useDesktopServer && (
            <div className="prop-group">
              <label className="prop-label">GitHub PAT (gist scope · stored locally only)</label>
              <input
                type="password"
                className="input"
                placeholder="ghp_..."
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
          )}
        </div>
        <div className="modal-footer">
          <span className="prop-muted">Merges newer issues by timestamp</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={syncing}>
              <RefreshCw size={13} className={syncing ? 'spin' : ''} />
              <span>{syncing ? 'Syncing...' : 'Sync Gist'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function CommandPalette({
  issues,
  projects,
  savedViews,
  selectedIssue,
  onClose,
  onCreateIssue,
  onToggleViewMode,
  onToggleFilters,
  onOpenCycles,
  onOpenImportRepos,
  onOpenSync,
  onExportJson,
  onSelectScope,
  onSelectSavedView,
  onOpenIssue,
  onCopyBranch,
}: {
  issues: Issue[];
  projects: Project[];
  savedViews: SavedView[];
  selectedIssue: Issue | null;
  onClose: () => void;
  onCreateIssue: () => void;
  onToggleViewMode: () => void;
  onToggleFilters: () => void;
  onOpenCycles: () => void;
  onOpenImportRepos?: () => void;
  onOpenSync?: () => void;
  onExportJson?: () => void;
  onSelectScope: (scope: string) => void;
  onSelectSavedView: (view: SavedView) => void;
  onOpenIssue: (issueId: string) => void;
  onCopyBranch: (issue: Issue) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const matchingIssues = issues
    .filter(
      (i) =>
        !q || i.title.toLowerCase().includes(q) || i.id.toLowerCase().includes(q)
    )
    .slice(0, 8);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
            <Search size={14} color="#62656e" />
            <input
              autoFocus
              className="input"
              style={{ border: 'none', padding: 0, background: 'transparent' }}
              placeholder="Type a command, project, view, or search issues..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="palette-list">
          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onCreateIssue();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Plus size={13} />
              <span>Create New Issue</span>
            </span>
            <span className="kbd">C</span>
          </button>

          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onToggleViewMode();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <LayoutGrid size={13} />
              <span>Toggle List / Board View</span>
            </span>
            <span className="kbd">V</span>
          </button>

          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onToggleFilters();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Filter size={13} />
              <span>Toggle Filter Bar</span>
            </span>
            <span className="kbd">F</span>
          </button>

          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onOpenCycles();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <IterationCcw size={13} />
              <span>Go to Cycles</span>
            </span>
            <span className="prop-muted">View</span>
          </button>

          {onOpenImportRepos && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onOpenImportRepos();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitBranch size={13} />
                <span>Import GitHub Repositories</span>
              </span>
              <span className="prop-muted">GitHub</span>
            </button>
          )}

          {onOpenSync && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onOpenSync();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <RefreshCw size={13} />
                <span>Sync &amp; Backup (Gist / JSON)</span>
              </span>
              <span className="prop-muted">Sync</span>
            </button>
          )}

          {onExportJson && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onExportJson();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Download size={13} />
                <span>Export Workspace JSON</span>
              </span>
              <span className="prop-muted">Backup</span>
            </button>
          )}

          {selectedIssue && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onCopyBranch(selectedIssue);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitBranch size={13} />
                <span>Copy Git branch for {selectedIssue.id}</span>
              </span>
              <span className="prop-muted">Git</span>
            </button>
          )}

          {savedViews
            .filter((v) => !q || v.name.toLowerCase().includes(q))
            .map((view) => (
              <button
                key={view.id}
                className="palette-item"
                onClick={() => {
                  onClose();
                  onSelectSavedView(view);
                }}
              >
                <span>View: {view.name}</span>
                <span className="prop-muted">Saved View</span>
              </button>
            ))}

          {projects
            .filter((p) => !q || p.name.toLowerCase().includes(q))
            .map((proj) => (
              <button
                key={proj.id}
                className="palette-item"
                onClick={() => {
                  onClose();
                  onSelectScope(proj.id);
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: proj.color,
                    }}
                  />
                  <span>Project: {proj.name}</span>
                </span>
                <span className="prop-muted">{proj.key}</span>
              </button>
            ))}

          {matchingIssues.map((issue) => (
            <button
              key={issue.id}
              className="palette-item"
              onClick={() => {
                onClose();
                onOpenIssue(issue.id);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <StatusIcon status={issue.status} />
                <span className="issue-id">{issue.id}</span>
                <span>{issue.title}</span>
              </span>
              <AlertCircle size={12} color="#62656e" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
