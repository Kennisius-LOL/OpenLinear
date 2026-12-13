import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  MessageSquare,
  Plus,
  Send,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { pushIssueToGitHub, setGitHubIssueState } from '../store';
import {
  PRIORITY_META,
  STATUS_META,
  type Cycle,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type Project,
} from '../types';
import { formatRelativeTime, getDescendantIds, toBranchName } from '../utils/git';
import { PriorityDot, StatusIcon } from './Icons';
import { MarkdownView } from './MarkdownView';

interface IssueDetailViewProps {
  issue: Issue;
  allIssues: Issue[];
  projects: Project[];
  cycles: Cycle[];
  allLabels: string[];
  onBack: () => void;
  onSelectIssue: (id: string) => void;
  onUpdateIssue: (id: string, patch: Partial<Issue>, activityMsg?: string) => void;
  onDeleteIssue: (id: string) => void;
  onCreateSubIssue: (parent: Issue, title: string) => void;
  onAddComment: (issueId: string, body: string) => void;
  onDeleteComment: (issueId: string, commentId: string) => void;
  onCopyBranch: (issue: Issue, withCheckout: boolean) => void;
  onNotify: (message: string) => void;
}

export function IssueDetailView({
  issue,
  allIssues,
  projects,
  cycles,
  allLabels,
  onBack,
  onSelectIssue,
  onUpdateIssue,
  onDeleteIssue,
  onCreateSubIssue,
  onAddComment,
  onDeleteComment,
  onCopyBranch,
  onNotify,
}: IssueDetailViewProps) {
  const [titleDraft, setTitleDraft] = useState(issue.title);
  const [descDraft, setDescDraft] = useState(issue.description);
  const [isEditingDesc, setIsEditingDesc] = useState(!issue.description.trim());
  const [subTitle, setSubTitle] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [pushingGh, setPushingGh] = useState(false);
  const [togglingGhState, setTogglingGhState] = useState(false);

  useEffect(() => {
    setTitleDraft(issue.title);
    setDescDraft(issue.description);
    setIsEditingDesc(!issue.description.trim());
    setSubTitle('');
    setLabelDraft('');
    setCommentDraft('');
  }, [issue.id]);

  const project = useMemo(
    () => projects.find((p) => p.id === issue.projectId),
    [projects, issue.projectId]
  );

  const parentIssue = useMemo(
    () => (issue.parentId ? allIssues.find((i) => i.id === issue.parentId) ?? null : null),
    [allIssues, issue.parentId]
  );

  const subIssues = useMemo(
    () => allIssues.filter((i) => i.parentId === issue.id),
    [allIssues, issue.id]
  );

  const subDoneCount = useMemo(
    () => subIssues.filter((i) => i.status === 'done').length,
    [subIssues]
  );

  const invalidParentIds = useMemo(() => {
    const descendants = getDescendantIds(allIssues, issue.id);
    descendants.add(issue.id);
    return descendants;
  }, [allIssues, issue.id]);

  const timeline = useMemo(() => {
    const items: Array<
      | { kind: 'activity'; id: string; createdAt: string; message: string }
      | { kind: 'comment'; id: string; createdAt: string; body: string; author: string }
    > = [
      ...issue.activity.map((a) => ({
        kind: 'activity' as const,
        id: a.id,
        createdAt: a.createdAt,
        message: a.message,
      })),
      ...issue.comments.map((c) => ({
        kind: 'comment' as const,
        id: c.id,
        createdAt: c.createdAt,
        body: c.body,
        author: c.author,
      })),
    ];
    items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return items;
  }, [issue.activity, issue.comments]);

  function commitTitle() {
    const next = titleDraft.trim();
    if (!next) {
      setTitleDraft(issue.title);
      return;
    }
    if (next !== issue.title) {
      onUpdateIssue(issue.id, { title: next }, `Renamed issue to "${next}"`);
    }
  }

  function commitDescription() {
    if (descDraft !== issue.description) {
      onUpdateIssue(issue.id, { description: descDraft });
    }
  }

  function handleToggleTask(lineIndex: number) {
    const lines = issue.description.split('\n');
    const line = lines[lineIndex];
    if (!line) return;
    if (/^[-*]\s+\[\s\]\s+/.test(line)) {
      lines[lineIndex] = line.replace(/^([-*]\s+)\[\s\](\s+)/, '$1[x]$2');
    } else if (/^[-*]\s+\[[xX]\]\s+/.test(line)) {
      lines[lineIndex] = line.replace(/^([-*]\s+)\[[xX]\](\s+)/, '$1[ ]$2');
    } else {
      return;
    }
    const updated = lines.join('\n');
    setDescDraft(updated);
    onUpdateIssue(issue.id, { description: updated });
  }

  function submitSubIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!subTitle.trim()) return;
    onCreateSubIssue(issue, subTitle.trim());
    setSubTitle('');
  }

  function addLabel(raw: string) {
    const clean = raw.trim().toLowerCase();
    if (!clean) return;
    if (!issue.labels.includes(clean)) {
      onUpdateIssue(
        issue.id,
        { labels: [...issue.labels, clean] },
        `Added label "${clean}"`
      );
    }
    setLabelDraft('');
  }

  function removeLabel(lbl: string) {
    onUpdateIssue(
      issue.id,
      { labels: issue.labels.filter((l) => l !== lbl) },
      `Removed label "${lbl}"`
    );
  }

  function submitComment(e?: React.FormEvent) {
    e?.preventDefault();
    if (!commentDraft.trim()) return;
    onAddComment(issue.id, commentDraft.trim());
    setCommentDraft('');
  }

  async function handlePushToGitHub() {
    if (!project?.githubRepo) return;
    setPushingGh(true);
    try {
      const ghRef = await pushIssueToGitHub({
        repo: project.githubRepo,
        title: `[${issue.id}] ${issue.title}`,
        body: issue.description || `Tracked locally in OpenLinear (${issue.id}).`,
        labels: issue.labels,
      });
      onUpdateIssue(
        issue.id,
        { githubRef: ghRef },
        `Pushed to GitHub ${ghRef.repo}#${ghRef.number}`
      );
      onNotify(`Created GitHub issue #${ghRef.number} in ${ghRef.repo}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'GitHub push failed');
    } finally {
      setPushingGh(false);
    }
  }

  async function handleToggleGitHubState() {
    if (!issue.githubRef) return;
    const nextState: 'open' | 'closed' = issue.githubRef.state === 'closed' ? 'open' : 'closed';
    setTogglingGhState(true);
    try {
      await setGitHubIssueState({
        repo: issue.githubRef.repo,
        number: issue.githubRef.number,
        state: nextState,
      });
      onUpdateIssue(
        issue.id,
        {
          githubRef: { ...issue.githubRef, state: nextState },
          status: nextState === 'closed' ? 'done' : 'todo',
        },
        `${nextState === 'closed' ? 'Closed' : 'Reopened'} GitHub issue ${issue.githubRef.repo}#${issue.githubRef.number}`
      );
      onNotify(
        `${nextState === 'closed' ? 'Closed' : 'Reopened'} ${issue.githubRef.repo}#${issue.githubRef.number}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update GitHub issue state');
    } finally {
      setTogglingGhState(false);
    }
  }

  const branchName = toBranchName(issue);
  const labelSuggestions = allLabels.filter(
    (l) => !issue.labels.includes(l) && (!labelDraft || l.includes(labelDraft.toLowerCase()))
  );

  return (
    <div className="detail-container">
      <div className="detail-breadcrumb">
        <div className="detail-breadcrumb-left">
          <button className="btn btn-xs" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Issues</span>
          </button>
          {project && (
            <span className="pill pill-indigo">{project.name}</span>
          )}
          {parentIssue && (
            <button
              className="pill pill-interactive"
              onClick={() => onSelectIssue(parentIssue.id)}
              title={`Open parent ${parentIssue.id}`}
            >
              <span>Parent: {parentIssue.id}</span>
            </button>
          )}
          <span className="issue-id" style={{ color: 'var(--primary)', fontSize: 13 }}>
            {issue.id}
          </span>
        </div>

        <div className="detail-breadcrumb-right">
          <button
            className="btn btn-xs"
            onClick={() => onCopyBranch(issue, false)}
            title={`Copy branch: ${branchName}`}
          >
            <GitBranch size={12} />
            <span>Copy Branch</span>
          </button>
          <button
            className="btn btn-xs"
            onClick={() => onCopyBranch(issue, true)}
            title={`Copy: git checkout -b ${branchName}`}
          >
            <Terminal size={12} />
            <span>Copy Checkout</span>
          </button>
        </div>
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          <input
            className="detail-title-input"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            placeholder="Issue title"
          />

          <div className="detail-section">
            <div className="detail-section-header">
              <span>Description</span>
              <button
                className="btn-ghost-sm"
                onClick={() => {
                  if (isEditingDesc) commitDescription();
                  setIsEditingDesc((v) => !v);
                }}
              >
                {isEditingDesc ? (
                  <>
                    <Check size={12} />
                    <span>Preview</span>
                  </>
                ) : (
                  <span>Edit Markdown</span>
                )}
              </button>
            </div>

            {isEditingDesc ? (
              <textarea
                className="textarea detail-desc-textarea"
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onBlur={commitDescription}
                placeholder="Write Markdown description... Supports # headings, **bold**, `code`, - [ ] tasks, and [links](https://...)"
              />
            ) : (
              <div
                className="detail-desc-preview"
                onClick={() => setIsEditingDesc(true)}
                title="Click to edit Markdown"
              >
                <MarkdownView text={issue.description} onToggleTask={handleToggleTask} />
              </div>
            )}
          </div>

          <div className="detail-card">
            <div className="detail-section-header">
              <span>Sub-issues</span>
              {subIssues.length > 0 && (
                <span className="nav-count">
                  {subDoneCount}/{subIssues.length} done
                </span>
              )}
            </div>

            {subIssues.length > 0 && (
              <div className="subissue-progress-track">
                <div
                  className="subissue-progress-fill"
                  style={{
                    width: `${Math.round((subDoneCount / subIssues.length) * 100)}%`,
                  }}
                />
              </div>
            )}

            {subIssues.length > 0 && (
              <div className="issue-list" style={{ marginBottom: 8 }}>
                {subIssues.map((sub) => (
                  <div key={sub.id} className="issue-row subissue-row">
                    <div className="issue-row-left">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateIssue(
                            sub.id,
                            { status: sub.status === 'done' ? 'todo' : 'done' },
                            `Marked ${sub.id} ${sub.status === 'done' ? 'Todo' : 'Done'}`
                          )
                        }
                        title="Toggle done"
                      >
                        <StatusIcon status={sub.status} />
                      </button>
                      <span className="issue-id">{sub.id}</span>
                      <button
                        type="button"
                        className="subissue-link"
                        onClick={() => onSelectIssue(sub.id)}
                      >
                        {sub.title}
                      </button>
                    </div>
                    <div className="issue-row-right">
                      <PriorityDot priority={sub.priority} />
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        title="Unlink parent"
                        onClick={() =>
                          onUpdateIssue(sub.id, { parentId: null }, `Unlinked from ${issue.id}`)
                        }
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form className="subissue-add-form" onSubmit={submitSubIssue}>
              <Plus size={13} color="#62656e" />
              <input
                className="subissue-add-input"
                placeholder="Add sub-issue and press Enter..."
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
              />
            </form>
          </div>

          <div className="detail-section">
            <div className="detail-section-header">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <MessageSquare size={13} />
                <span>Activity & Comments</span>
              </span>
              <span className="nav-count">{timeline.length}</span>
            </div>

            {timeline.length > 0 && (
              <div className="timeline-list">
                {timeline.map((item) =>
                  item.kind === 'activity' ? (
                    <div key={item.id} className="timeline-activity">
                      <span className="timeline-dot" />
                      <span>{item.message}</span>
                      <span className="timeline-time">{formatRelativeTime(item.createdAt)}</span>
                    </div>
                  ) : (
                    <div key={item.id} className="timeline-comment">
                      <div className="timeline-comment-header">
                        <span className="timeline-author">{item.author}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="timeline-time">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                          <button
                            type="button"
                            className="btn-ghost-sm"
                            title="Delete comment"
                            onClick={() => onDeleteComment(issue.id, item.id)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                      <MarkdownView text={item.body} />
                    </div>
                  )
                )}
              </div>
            )}

            <form className="comment-form" onSubmit={submitComment}>
              <textarea
                className="textarea comment-textarea"
                placeholder="Leave a comment (Markdown supported · Ctrl+Enter to post)..."
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    submitComment();
                  }
                }}
              />
              <div className="comment-form-footer">
                <span className="kbd">Ctrl+Enter</span>
                <button type="submit" className="btn btn-primary btn-xs">
                  <Send size={12} />
                  <span>Comment</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        <aside className="detail-sidebar">
          <div className="prop-group">
            <label className="prop-label">Status</label>
            <select
              className="select"
              value={issue.status}
              onChange={(e) => {
                const next = e.target.value as IssueStatus;
                onUpdateIssue(
                  issue.id,
                  { status: next },
                  `Status changed to ${STATUS_META[next].label}`
                );
              }}
            >
              {(Object.keys(STATUS_META) as IssueStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
          </div>

          <div className="prop-group">
            <label className="prop-label">Priority</label>
            <select
              className="select"
              value={issue.priority}
              onChange={(e) => {
                const next = e.target.value as IssuePriority;
                onUpdateIssue(
                  issue.id,
                  { priority: next },
                  `Priority set to ${PRIORITY_META[next].label}`
                );
              }}
            >
              {(Object.keys(PRIORITY_META) as IssuePriority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
          </div>

          <div className="prop-group">
            <label className="prop-label">Project</label>
            <select
              className="select"
              value={issue.projectId}
              onChange={(e) => {
                const nextProj = projects.find((p) => p.id === e.target.value);
                onUpdateIssue(
                  issue.id,
                  { projectId: e.target.value },
                  `Moved to project ${nextProj?.name ?? e.target.value}`
                );
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="prop-group">
            <label className="prop-label">Cycle</label>
            <select
              className="select"
              value={issue.cycleId ?? ''}
              onChange={(e) => {
                const nextCycleId = e.target.value || null;
                const cycleName = cycles.find((c) => c.id === nextCycleId)?.name;
                onUpdateIssue(
                  issue.id,
                  { cycleId: nextCycleId },
                  cycleName ? `Assigned to ${cycleName}` : 'Removed from cycle'
                );
              }}
            >
              <option value="">No cycle</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
          </div>

          <div className="prop-group">
            <label className="prop-label">Parent Issue</label>
            <select
              className="select"
              value={issue.parentId ?? ''}
              onChange={(e) => {
                const nextParent = e.target.value || null;
                onUpdateIssue(
                  issue.id,
                  { parentId: nextParent },
                  nextParent ? `Set parent to ${nextParent}` : 'Removed parent issue'
                );
              }}
            >
              <option value="">None</option>
              {allIssues
                .filter((i) => !invalidParentIds.has(i.id))
                .map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.id} · {candidate.title.slice(0, 32)}
                  </option>
                ))}
            </select>
          </div>

          <div className="prop-group">
            <label className="prop-label">Labels</label>
            <div className="label-chips-wrap">
              {issue.labels.map((lbl) => (
                <span key={lbl} className="pill">
                  <span>{lbl}</span>
                  <button type="button" onClick={() => removeLabel(lbl)} title="Remove label">
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addLabel(labelDraft);
              }}
            >
              <input
                className="input"
                placeholder="Add label + Enter"
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
              />
            </form>
            {labelSuggestions.length > 0 && (
              <div className="label-suggestions">
                {labelSuggestions.slice(0, 5).map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    className="pill pill-interactive"
                    onClick={() => addLabel(lbl)}
                  >
                    + {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="prop-group">
            <label className="prop-label">Git & GitHub</label>
            <div className="branch-box">
              <code className="branch-name">{branchName}</code>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => onCopyBranch(issue, false)}
                title="Copy branch name"
              >
                <Copy size={12} />
              </button>
            </div>
            {issue.githubRef ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <a
                  href={issue.githubRef.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-xs"
                  style={{ justifyContent: 'space-between' }}
                >
                  <span>
                    {issue.githubRef.repo}#{issue.githubRef.number} (
                    {issue.githubRef.state ?? 'open'})
                  </span>
                  <ExternalLink size={12} />
                </a>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={togglingGhState}
                  onClick={handleToggleGitHubState}
                >
                  <span>
                    {togglingGhState
                      ? 'Updating GitHub...'
                      : issue.githubRef.state === 'closed'
                        ? 'Reopen on GitHub'
                        : 'Close on GitHub'}
                  </span>
                </button>
              </div>
            ) : project?.githubRepo ? (
              <button
                type="button"
                className="btn btn-xs"
                disabled={pushingGh}
                onClick={handlePushToGitHub}
              >
                <Upload size={12} />
                <span>{pushingGh ? 'Pushing...' : `Push to ${project.githubRepo}`}</span>
              </button>
            ) : (
              <span className="prop-muted">Link a GitHub repo on the project to push issues.</span>
            )}
          </div>

          <div className="prop-group prop-meta">
            <div>Created {formatRelativeTime(issue.createdAt)}</div>
            <div>Updated {formatRelativeTime(issue.updatedAt)}</div>
          </div>

          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => onDeleteIssue(issue.id)}
          >
            <Trash2 size={13} />
            <span>Delete Issue</span>
          </button>
        </aside>
      </div>
    </div>
  );
}
