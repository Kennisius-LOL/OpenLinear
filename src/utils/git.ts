import type { Issue } from '../types';

export function toBranchName(issue: Pick<Issue, 'id' | 'title'>): string {
  const idPart = issue.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const slug = issue.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  const combined = slug ? `${idPart}-${slug}` : idPart;
  return combined.slice(0, 52).replace(/-+$/, '');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to textarea copy below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function nextIssueId(issues: Issue[], projectKey: string): string {
  const prefix = `${projectKey}-`;
  let max = 0;
  for (const issue of issues) {
    if (issue.id.startsWith(prefix)) {
      const num = Number(issue.id.slice(prefix.length));
      if (!Number.isNaN(num) && num > max) max = num;
    }
  }
  return `${prefix}${max + 1}`;
}

export function getDescendantIds(issues: Issue[], rootId: string): Set<string> {
  const result = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const issue of issues) {
      if (issue.parentId === current && !result.has(issue.id)) {
        result.add(issue.id);
        queue.push(issue.id);
      }
    }
  }
  return result;
}

export function addDaysIso(dateStr: string, days: number): string {
  const base = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date();
  return new Date(base.getTime() + days * 86400_000).toISOString().slice(0, 10);
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
