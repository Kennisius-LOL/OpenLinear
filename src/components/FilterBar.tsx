import { useState } from 'react';
import { BookmarkPlus, Filter, X } from 'lucide-react';
import {
  EMPTY_FILTERS,
  PRIORITY_META,
  STATUS_META,
  hasActiveFilters,
  type Cycle,
  type FilterCriteria,
  type IssuePriority,
  type IssueStatus,
  type Project,
} from '../types';

interface FilterBarProps {
  filters: FilterCriteria;
  projects: Project[];
  cycles: Cycle[];
  allLabels: string[];
  onChange: (next: FilterCriteria) => void;
  onSaveView: (name: string) => void;
}

function toggleValue<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function FilterBar({
  filters,
  projects,
  cycles,
  allLabels,
  onChange,
  onSaveView,
}: FilterBarProps) {
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [viewName, setViewName] = useState('');

  const active = hasActiveFilters(filters);

  function submitSave(e: React.FormEvent) {
    e.preventDefault();
    if (!viewName.trim()) return;
    onSaveView(viewName.trim());
    setViewName('');
    setShowSaveForm(false);
  }

  return (
    <div className="filter-bar">
      <div className="filter-controls">
        <span className="filter-label">
          <Filter size={12} />
          <span>Filters</span>
        </span>

        <select
          className="filter-select"
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            onChange({
              ...filters,
              statuses: toggleValue(filters.statuses, e.target.value as IssueStatus),
            });
          }}
        >
          <option value="">+ Status</option>
          {(Object.keys(STATUS_META) as IssueStatus[]).map((s) => (
            <option key={s} value={s}>
              {filters.statuses.includes(s) ? `✓ ${STATUS_META[s].label}` : STATUS_META[s].label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            onChange({
              ...filters,
              priorities: toggleValue(filters.priorities, e.target.value as IssuePriority),
            });
          }}
        >
          <option value="">+ Priority</option>
          {(Object.keys(PRIORITY_META) as IssuePriority[]).map((p) => (
            <option key={p} value={p}>
              {filters.priorities.includes(p)
                ? `✓ ${PRIORITY_META[p].label}`
                : PRIORITY_META[p].label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            onChange({
              ...filters,
              projectIds: toggleValue(filters.projectIds, e.target.value),
            });
          }}
        >
          <option value="">+ Project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {filters.projectIds.includes(p.id) ? `✓ ${p.name}` : p.name}
            </option>
          ))}
        </select>

        {allLabels.length > 0 && (
          <select
            className="filter-select"
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              onChange({
                ...filters,
                labels: toggleValue(filters.labels, e.target.value),
              });
            }}
          >
            <option value="">+ Label</option>
            {allLabels.map((lbl) => (
              <option key={lbl} value={lbl}>
                {filters.labels.includes(lbl) ? `✓ ${lbl}` : lbl}
              </option>
            ))}
          </select>
        )}

        {cycles.length > 0 && (
          <select
            className="filter-select"
            value={filters.cycleId ?? ''}
            onChange={(e) =>
              onChange({
                ...filters,
                cycleId: e.target.value || null,
              })
            }
          >
            <option value="">All Cycles</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.status})
              </option>
            ))}
          </select>
        )}

        <label className="filter-checkbox">
          <input
            type="checkbox"
            checked={filters.hideSubIssues}
            onChange={(e) => onChange({ ...filters, hideSubIssues: e.target.checked })}
          />
          <span>Top-level only</span>
        </label>

        <div className="filter-spacer" />

        {active && (
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => onChange({ ...EMPTY_FILTERS })}
          >
            Clear all
          </button>
        )}

        {showSaveForm ? (
          <form className="save-view-inline" onSubmit={submitSave}>
            <input
              autoFocus
              className="filter-save-input"
              placeholder="View name..."
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-xs">
              Save
            </button>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setShowSaveForm(false)}
            >
              <X size={12} />
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => setShowSaveForm(true)}
            title="Save current filter as a custom view"
          >
            <BookmarkPlus size={12} />
            <span>Save View</span>
          </button>
        )}
      </div>

      {active && (
        <div className="filter-chips">
          {filters.statuses.map((s) => (
            <button
              key={`st-${s}`}
              className="filter-chip"
              onClick={() =>
                onChange({ ...filters, statuses: filters.statuses.filter((x) => x !== s) })
              }
            >
              <span>Status: {STATUS_META[s].label}</span>
              <X size={11} />
            </button>
          ))}
          {filters.priorities.map((p) => (
            <button
              key={`pr-${p}`}
              className="filter-chip"
              onClick={() =>
                onChange({ ...filters, priorities: filters.priorities.filter((x) => x !== p) })
              }
            >
              <span>Priority: {PRIORITY_META[p].label}</span>
              <X size={11} />
            </button>
          ))}
          {filters.projectIds.map((pid) => {
            const proj = projects.find((p) => p.id === pid);
            return (
              <button
                key={`pj-${pid}`}
                className="filter-chip"
                onClick={() =>
                  onChange({ ...filters, projectIds: filters.projectIds.filter((x) => x !== pid) })
                }
              >
                <span>Project: {proj?.name ?? pid}</span>
                <X size={11} />
              </button>
            );
          })}
          {filters.labels.map((lbl) => (
            <button
              key={`lb-${lbl}`}
              className="filter-chip"
              onClick={() =>
                onChange({ ...filters, labels: filters.labels.filter((x) => x !== lbl) })
              }
            >
              <span>Label: {lbl}</span>
              <X size={11} />
            </button>
          ))}
          {filters.cycleId && (
            <button
              className="filter-chip"
              onClick={() => onChange({ ...filters, cycleId: null })}
            >
              <span>Cycle: {cycles.find((c) => c.id === filters.cycleId)?.name ?? filters.cycleId}</span>
              <X size={11} />
            </button>
          )}
          {filters.hideSubIssues && (
            <button
              className="filter-chip"
              onClick={() => onChange({ ...filters, hideSubIssues: false })}
            >
              <span>Top-level only</span>
              <X size={11} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
