import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, FastForward, Plus, Trash2 } from 'lucide-react';
import type { Cycle, Issue, Project } from '../types';
import { PriorityDot, StatusIcon } from './Icons';

interface CyclesViewProps {
  cycles: Cycle[];
  issues: Issue[];
  projects: Project[];
  onCreateCycle: (cycle: Omit<Cycle, 'id'>) => void;
  onActivateCycle: (cycleId: string) => void;
  onCompleteAndRollover: (cycleId: string) => void;
  onDeleteCycle: (cycleId: string) => void;
  onSelectIssue: (issueId: string) => void;
  onCreateIssueInCycle: (cycleId: string) => void;
}

function addDaysIso(dateStr: string, days: number): string {
  const base = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date();
  const next = new Date(base.getTime() + days * 86400_000);
  return next.toISOString().slice(0, 10);
}

function daysRemaining(endDate: string): number {
  const end = Date.parse(`${endDate}T23:59:59Z`);
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.ceil((end - Date.now()) / 86400_000));
}

export function CyclesView({
  cycles,
  issues,
  projects,
  onCreateCycle,
  onActivateCycle,
  onCompleteAndRollover,
  onDeleteCycle,
  onSelectIssue,
  onCreateIssueInCycle,
}: CyclesViewProps) {
  const [showNewForm, setShowNewForm] = useState(false);
  const [name, setName] = useState(`Cycle ${cycles.length + 1}`);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(addDaysIso(new Date().toISOString().slice(0, 10), 14));
  const [status, setStatus] = useState<Cycle['status']>(
    cycles.some((c) => c.status === 'active') ? 'upcoming' : 'active'
  );
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);

  const activeCycle = useMemo(
    () => cycles.find((c) => c.status === 'active') ?? null,
    [cycles]
  );

  const inspectedCycle = useMemo(() => {
    if (selectedCycleId) {
      const found = cycles.find((c) => c.id === selectedCycleId);
      if (found) return found;
    }
    return activeCycle ?? cycles[0] ?? null;
  }, [selectedCycleId, cycles, activeCycle]);

  const cycleIssues = useMemo(() => {
    if (!inspectedCycle) return [];
    return issues.filter((i) => i.cycleId === inspectedCycle.id);
  }, [issues, inspectedCycle]);

  const stats = useMemo(() => {
    const total = cycleIssues.length;
    const done = cycleIssues.filter((i) => i.status === 'done').length;
    const inProgress = cycleIssues.filter((i) => i.status === 'in_progress').length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, inProgress, pct };
  }, [cycleIssues]);

  function submitNewCycle(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !startDate || !endDate) return;
    onCreateCycle({ name: name.trim(), startDate, endDate, status });
    setShowNewForm(false);
    setName(`Cycle ${cycles.length + 2}`);
  }

  return (
    <div className="cycles-view">
      <div className="page-header">
        <div>
          <h1 className="page-title">Cycles &amp; Roadmap</h1>
          <p className="page-subtitle">
            Delivery milestones, sprint velocity, and unfinished work rollover.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowNewForm((v) => !v)}>
          <Plus size={15} />
          <span>New Cycle</span>
        </button>
      </div>

      {showNewForm && (
        <form className="cycle-form-card" onSubmit={submitNewCycle}>
          <div className="cycle-form-grid">
            <input
              autoFocus
              className="input"
              placeholder="Cycle name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              type="date"
              className="input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <input
              type="date"
              className="input"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            <select
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value as Cycle['status'])}
            >
              <option value="active">Active</option>
              <option value="upcoming">Upcoming</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <div className="cycle-form-actions">
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => setEndDate(addDaysIso(startDate, 7))}
              >
                1 week
              </button>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => setEndDate(addDaysIso(startDate, 14))}
              >
                2 weeks
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-xs" onClick={() => setShowNewForm(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-xs">
                Create Cycle
              </button>
            </div>
          </div>
        </form>
      )}

      {inspectedCycle ? (
        <div className="cycle-hero-card">
          <div className="cycle-hero-top">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="cycle-hero-title">{inspectedCycle.name}</span>
                <span className={`pill cycle-badge-${inspectedCycle.status}`}>
                  {inspectedCycle.status}
                </span>
              </div>
              <div className="cycle-dates">
                <Calendar size={12} />
                <span>
                  {inspectedCycle.startDate} → {inspectedCycle.endDate}
                </span>
                {inspectedCycle.status === 'active' && (
                  <span>· {daysRemaining(inspectedCycle.endDate)}d left</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-xs"
                onClick={() => onCreateIssueInCycle(inspectedCycle.id)}
              >
                <Plus size={12} />
                <span>Add Issue</span>
              </button>
              {inspectedCycle.status === 'upcoming' && (
                <button
                  className="btn btn-primary btn-xs"
                  onClick={() => onActivateCycle(inspectedCycle.id)}
                >
                  <CheckCircle2 size={12} />
                  <span>Set Active</span>
                </button>
              )}
              {inspectedCycle.status === 'active' && (
                <button
                  className="btn btn-primary btn-xs"
                  onClick={() => onCompleteAndRollover(inspectedCycle.id)}
                  title="Mark cycle complete and roll over unfinished issues to a new cycle"
                >
                  <FastForward size={12} />
                  <span>Complete & Rollover</span>
                </button>
              )}
            </div>
          </div>

          <div className="cycle-progress-row">
            <div className="cycle-progress-track">
              {stats.total > 0 && (
                <>
                  <div
                    className="cycle-progress-done"
                    style={{ width: `${(stats.done / stats.total) * 100}%` }}
                  />
                  <div
                    className="cycle-progress-active"
                    style={{ width: `${(stats.inProgress / stats.total) * 100}%` }}
                  />
                </>
              )}
            </div>
            <span className="nav-count">
              {stats.done}/{stats.total} ({stats.pct}%)
            </span>
          </div>

          {cycleIssues.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 12 }}>
              No issues in this cycle yet.
            </div>
          ) : (
            <div className="issue-list" style={{ marginTop: 12 }}>
              {cycleIssues.map((issue) => {
                const proj = projects.find((p) => p.id === issue.projectId);
                return (
                  <div
                    key={issue.id}
                    className="issue-row"
                    onClick={() => onSelectIssue(issue.id)}
                  >
                    <div className="issue-row-left">
                      <PriorityDot priority={issue.priority} />
                      <span className="issue-id">{issue.id}</span>
                      <StatusIcon status={issue.status} />
                      <span className="issue-title">{issue.title}</span>
                    </div>
                    <div className="issue-row-right">
                      {proj && (
                        <span className="pill">
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: proj.color,
                            }}
                          />
                          {proj.name}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="empty-state">No cycles created yet. Create one to track sprints.</div>
      )}

      {projects.length > 0 && (
        <div className="detail-section" style={{ marginTop: 8 }}>
          <div className="detail-section-header">
            <span>Project Roadmap</span>
            <span className="nav-count">{projects.length} projects</span>
          </div>
          <div className="roadmap-card">
            <div className="roadmap-header-grid">
              <span className="prop-label">Project Milestone</span>
              <span className="nav-count" style={{ textAlign: 'center' }}>W1</span>
              <span className="nav-count" style={{ textAlign: 'center' }}>W2</span>
              <span className="nav-count" style={{ textAlign: 'center', color: 'var(--primary)' }}>
                W3 · Active
              </span>
              <span className="nav-count" style={{ textAlign: 'center' }}>W4</span>
            </div>
            {projects.map((proj, idx) => {
              const pIssues = issues.filter((i) => i.projectId === proj.id);
              const pDone = pIssues.filter((i) => i.status === 'done').length;
              const pct = pIssues.length > 0 ? Math.round((pDone / pIssues.length) * 100) : 0;
              const barClass =
                pct === 100 && pIssues.length > 0
                  ? 'roadmap-bar-emerald'
                  : idx % 2 === 0
                    ? 'roadmap-bar-indigo'
                    : 'roadmap-bar-copper';
              const spanStart = (idx % 2) + 2;
              return (
                <div key={proj.id} className="roadmap-row">
                  <div>
                    <div style={{ fontWeight: 600 }}>{proj.name}</div>
                    <div className="nav-count">
                      {pDone}/{pIssues.length} · {pct}%
                    </div>
                  </div>
                  <div
                    style={{ gridColumn: `${spanStart} / span 3` }}
                    className={`roadmap-bar ${barClass}`}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {proj.githubRepo || `${proj.key} Delivery Track`}
                    </span>
                    <span className="nav-count" style={{ color: 'inherit' }}>
                      {pct}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {cycles.length > 0 && (
        <div className="detail-section" style={{ marginTop: 20 }}>
          <div className="detail-section-header">
            <span>All Cycles</span>
            <span className="nav-count">{cycles.length}</span>
          </div>
          <div className="issue-list">
            {cycles.map((c) => {
              const count = issues.filter((i) => i.cycleId === c.id).length;
              const done = issues.filter((i) => i.cycleId === c.id && i.status === 'done').length;
              return (
                <div
                  key={c.id}
                  className={`issue-row ${inspectedCycle?.id === c.id ? 'selected' : ''}`}
                  onClick={() => setSelectedCycleId(c.id)}
                >
                  <div className="issue-row-left">
                    <span className={`pill cycle-badge-${c.status}`}>{c.status}</span>
                    <span className="issue-title">{c.name}</span>
                    <span className="prop-muted">
                      {c.startDate} → {c.endDate}
                    </span>
                  </div>
                  <div className="issue-row-right">
                    <span className="nav-count">
                      {done}/{count} done
                    </span>
                    {count === 0 && (
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        title="Delete empty cycle"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCycle(c.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
