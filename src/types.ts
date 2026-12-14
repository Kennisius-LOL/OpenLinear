export type IssueStatus = 'backlog' | 'todo' | 'in_progress' | 'done' | 'canceled';
export type IssuePriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';
export type ViewMode = 'list' | 'board';

export interface Project {
  id: string;
  name: string;
  key: string;
  color: string;
  githubRepo?: string;
}

export interface Comment {
  id: string;
  body: string;
  createdAt: string;
  author: string;
}

export interface ActivityEntry {
  id: string;
  message: string;
  createdAt: string;
}

export interface GitHubRef {
  repo: string;
  number: number;
  url: string;
  state?: 'open' | 'closed';
}

export interface Cycle {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'upcoming' | 'active' | 'completed';
  updatedAt?: string;
}

export interface Issue {
  id: string;
  title: string;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  projectId: string;
  labels: string[];
  parentId: string | null;
  cycleId: string | null;
  comments: Comment[];
  activity: ActivityEntry[];
  githubRef?: GitHubRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface FilterCriteria {
  statuses: IssueStatus[];
  priorities: IssuePriority[];
  projectIds: string[];
  labels: string[];
  cycleId: string | null;
  hideSubIssues: boolean;
}

export interface SavedView {
  id: string;
  name: string;
  filters: FilterCriteria;
  viewMode: ViewMode;
}

export interface AppState {
  projects: Project[];
  issues: Issue[];
  cycles: Cycle[];
  savedViews: SavedView[];
  deletedIds?: Record<string, string>;
}

export const EMPTY_FILTERS: FilterCriteria = {
  statuses: [],
  priorities: [],
  projectIds: [],
  labels: [],
  cycleId: null,
  hideSubIssues: false,
};

export function hasActiveFilters(f: FilterCriteria): boolean {
  return (
    f.statuses.length > 0 ||
    f.priorities.length > 0 ||
    f.projectIds.length > 0 ||
    f.labels.length > 0 ||
    f.cycleId !== null ||
    f.hideSubIssues
  );
}

export const STATUS_META: Record<IssueStatus, { label: string; order: number }> = {
  in_progress: { label: 'In Progress', order: 0 },
  todo: { label: 'Todo', order: 1 },
  backlog: { label: 'Backlog', order: 2 },
  done: { label: 'Done', order: 3 },
  canceled: { label: 'Canceled', order: 4 },
};

export const PRIORITY_META: Record<IssuePriority, { label: string; color: string }> = {
  urgent: { label: 'Urgent', color: '#E5484D' },
  high: { label: 'High', color: '#F76B15' },
  medium: { label: 'Medium', color: '#FFB224' },
  low: { label: 'Low', color: '#8A8F98' },
  none: { label: 'No priority', color: '#555861' },
};
