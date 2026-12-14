import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function loadTsModule(relPath) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, relPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

const store = await loadTsModule('src/store.ts');
const git = await loadTsModule('src/utils/git.ts');

test('normalizeState upgrades legacy state payloads with defaults', () => {
  const normalized = store.normalizeState({
    projects: [{ id: 'p1', name: 'Core', key: 'COR', color: '#5E6AD2' }],
    issues: [{ id: 'COR-1', title: 'Legacy item', projectId: 'p1' }],
  });

  assert.equal(normalized.projects.length, 1);
  assert.deepEqual(normalized.cycles, []);
  assert.deepEqual(normalized.savedViews, []);
  assert.deepEqual(normalized.deletedIds, {});
  assert.equal(normalized.issues.length, 1);
  assert.equal(normalized.issues[0].status, 'todo');
  assert.equal(normalized.issues[0].priority, 'none');
  assert.equal(normalized.issues[0].parentId, null);
  assert.equal(normalized.issues[0].cycleId, null);
  assert.deepEqual(normalized.issues[0].comments, []);
  assert.deepEqual(normalized.issues[0].activity, []);
  assert.equal(normalized.issues[0].githubRef, null);
});

test('mergeStates merges newer updates and honors deletion tombstones', () => {
  const project = { id: 'p1', name: 'Core', key: 'COR', color: '#5E6AD2' };
  const baseIssue = {
    description: '',
    status: 'todo',
    priority: 'medium',
    projectId: 'p1',
    labels: [],
    parentId: null,
    cycleId: null,
    comments: [],
    activity: [],
    githubRef: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const local = store.normalizeState({
    projects: [project],
    cycles: [{ id: 'c1', name: 'Cycle 1', startDate: '2026-01-01', endDate: '2026-01-15', status: 'active' }],
    savedViews: [],
    issues: [
      { ...baseIssue, id: 'COR-1', title: 'Local older', updatedAt: '2026-01-02T00:00:00.000Z' },
      { ...baseIssue, id: 'COR-3', title: 'Local only', updatedAt: '2026-01-04T00:00:00.000Z' },
    ],
    deletedIds: {
      'COR-2': '2026-01-05T00:00:00.000Z',
      c2: '2026-01-05T00:00:00.000Z',
    },
  });

  const remote = store.normalizeState({
    projects: [{ ...project, githubRepo: 'Kennisius-LOL/OpenLinear' }],
    cycles: [
      { id: 'c1', name: 'Cycle 1', startDate: '2026-01-01', endDate: '2026-01-15', status: 'active' },
      { id: 'c2', name: 'Deleted cycle', startDate: '2026-01-16', endDate: '2026-01-30', status: 'upcoming' },
    ],
    savedViews: [],
    issues: [
      { ...baseIssue, id: 'COR-1', title: 'Remote newer', updatedAt: '2026-01-03T00:00:00.000Z' },
      { ...baseIssue, id: 'COR-2', title: 'Should stay deleted', updatedAt: '2026-01-04T00:00:00.000Z' },
    ],
    deletedIds: {},
  });

  const merged = store.mergeStates(local, remote);
  const byId = new Map(merged.issues.map((i) => [i.id, i]));

  assert.equal(merged.projects[0].githubRepo, 'Kennisius-LOL/OpenLinear');
  assert.equal(byId.get('COR-1')?.title, 'Remote newer');
  assert.equal(byId.has('COR-2'), false);
  assert.equal(byId.has('COR-3'), true);
  assert.deepEqual(
    merged.cycles.map((c) => c.id),
    ['c1']
  );
  assert.equal(merged.deletedIds['COR-2'], '2026-01-05T00:00:00.000Z');
});

test('mergeStates keeps newer cycle status and prevents duplicate active cycles', () => {
  const local = store.normalizeState({
    projects: [{ id: 'p1', name: 'Core', key: 'COR', color: '#5E6AD2' }],
    cycles: [
      {
        id: 'c1',
        name: 'Cycle 1',
        startDate: '2026-01-01',
        endDate: '2026-01-14',
        status: 'active',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    issues: [],
  });

  const remote = store.normalizeState({
    projects: [{ id: 'p1', name: 'Core', key: 'COR', color: '#5E6AD2' }],
    cycles: [
      {
        id: 'c1',
        name: 'Cycle 1',
        startDate: '2026-01-01',
        endDate: '2026-01-14',
        status: 'completed',
        updatedAt: '2026-01-15T00:00:00.000Z',
      },
      {
        id: 'c2',
        name: 'Cycle 2',
        startDate: '2026-01-15',
        endDate: '2026-01-29',
        status: 'active',
        updatedAt: '2026-01-15T00:00:01.000Z',
      },
    ],
    issues: [],
  });

  const merged = store.mergeStates(local, remote);
  const byId = new Map(merged.cycles.map((c) => [c.id, c]));
  assert.equal(byId.get('c1')?.status, 'completed');
  assert.equal(byId.get('c2')?.status, 'active');
  assert.equal(merged.cycles.filter((c) => c.status === 'active').length, 1);
});

test('git utilities generate branch names, next IDs, descendants, and ISO dates', () => {
  assert.equal(
    git.toBranchName({ id: 'LIN-42', title: 'Fix: CORS & Write Queue!!' }),
    'lin-42-fix-cors-write-queue'
  );
  assert.equal(
    git.nextIssueId([{ id: 'LIN-2' }, { id: 'LIN-10' }, { id: 'GEN-99' }], 'LIN'),
    'LIN-11'
  );
  const descendants = git.getDescendantIds(
    [
      { id: 'LIN-1', parentId: null },
      { id: 'LIN-2', parentId: 'LIN-1' },
      { id: 'LIN-3', parentId: 'LIN-2' },
      { id: 'LIN-4', parentId: null },
    ],
    'LIN-1'
  );
  assert.deepEqual(Array.from(descendants).sort(), ['LIN-2', 'LIN-3']);
  assert.equal(git.addDaysIso('2026-03-01', 14), '2026-03-15');
});
