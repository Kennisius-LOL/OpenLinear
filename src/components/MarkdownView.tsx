import React from 'react';
import { CheckSquare, Square } from 'lucide-react';

interface MarkdownViewProps {
  text: string;
  onToggleTask?: (lineIndex: number) => void;
  placeholder?: string;
}

function renderInline(line: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code key={`code-${keyIdx++}`} className="md-inline-code">
          {raw.slice(1, -1)}
        </code>
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(<strong key={`bold-${keyIdx++}`}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(<em key={`italic-${keyIdx++}`}>{raw.slice(1, -1)}</em>);
    } else if (raw.startsWith('[')) {
      const linkMatch = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        const safeHref = /^https?:\/\//i.test(href.trim()) ? href.trim() : null;
        if (safeHref) {
          tokens.push(
            <a
              key={`link-${keyIdx++}`}
              href={safeHref}
              target="_blank"
              rel="noreferrer"
              className="md-link"
              onClick={(e) => e.stopPropagation()}
            >
              {label}
            </a>
          );
        } else {
          tokens.push(label);
        }
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return tokens;
}

export function MarkdownView({ text, onToggleTask, placeholder }: MarkdownViewProps) {
  if (!text.trim()) {
    return (
      <div className="md-empty">{placeholder || 'No description yet. Click to add...'}</div>
    );
  }

  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      elements.push(
        <pre key={`pre-${i}`} className="md-code-block">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('### ')) {
      elements.push(
        <h4 key={`h3-${i}`} className="md-h3">
          {renderInline(line.slice(4))}
        </h4>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('## ')) {
      elements.push(
        <h3 key={`h2-${i}`} className="md-h2">
          {renderInline(line.slice(3))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('# ')) {
      elements.push(
        <h2 key={`h1-${i}`} className="md-h1">
          {renderInline(line.slice(2))}
        </h2>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('> ')) {
      elements.push(
        <blockquote key={`bq-${i}`} className="md-quote">
          {renderInline(line.slice(2))}
        </blockquote>
      );
      i += 1;
      continue;
    }

    const taskMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      const body = taskMatch[2];
      const lineIdx = i;
      elements.push(
        <div
          key={`task-${i}`}
          className="md-task-item"
          onClick={(e) => {
            if (onToggleTask) {
              e.stopPropagation();
              onToggleTask(lineIdx);
            }
          }}
        >
          <span className="md-task-icon">
            {checked ? (
              <CheckSquare size={14} color="#5E6AD2" />
            ) : (
              <Square size={14} color="#62656e" />
            )}
          </span>
          <span className={checked ? 'md-task-done' : ''}>{renderInline(body)}</span>
        </div>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const listItems: React.ReactNode[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]) && !/^[-*]\s+\[[ xX]\]/.test(lines[i])) {
        listItems.push(
          <li key={`li-${i}`}>{renderInline(lines[i].replace(/^[-*]\s+/, ''))}</li>
        );
        i += 1;
      }
      elements.push(
        <ul key={`ul-${i}`} className="md-ul">
          {listItems}
        </ul>
      );
      continue;
    }

    if (!line.trim()) {
      elements.push(<div key={`sp-${i}`} style={{ height: 6 }} />);
      i += 1;
      continue;
    }

    elements.push(
      <p key={`p-${i}`} className="md-p">
        {renderInline(line)}
      </p>
    );
    i += 1;
  }

  return <div className="md-root">{elements}</div>;
}
