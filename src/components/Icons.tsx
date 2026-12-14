import {
  CheckCircle2,
  Circle,
  CircleDashed,
  CircleDot,
  XCircle,
} from 'lucide-react';
import { PRIORITY_META, type IssuePriority, type IssueStatus } from '../types';

export function StatusIcon({ status, size = 15 }: { status: IssueStatus; size?: number }) {
  switch (status) {
    case 'backlog':
      return <CircleDashed size={size} color="#918FA1" />;
    case 'todo':
      return <Circle size={size} color="#C7C4D8" />;
    case 'in_progress':
      return <CircleDot size={size} color="#FFB68C" />;
    case 'done':
      return <CheckCircle2 size={size} color="#45DFA4" />;
    case 'canceled':
      return <XCircle size={size} color="#918FA1" />;
  }
}

export function PriorityDot({ priority }: { priority: IssuePriority }) {
  const colorMap: Record<IssuePriority, string> = {
    urgent: '#E2711F',
    high: '#FFB68C',
    medium: '#C3C0FF',
    low: '#918FA1',
    none: '#464555',
  };
  return (
    <span
      title={PRIORITY_META[priority].label}
      style={{
        width: 8,
        height: 8,
        borderRadius: '50%',
        background: colorMap[priority],
        display: 'inline-block',
        flexShrink: 0,
      }}
    />
  );
}
