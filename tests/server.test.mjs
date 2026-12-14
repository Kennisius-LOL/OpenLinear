import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 4291;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForHealth(timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not become healthy in time');
}

test('server.mjs enforces CORS, validates payloads, and persists state', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openlinear-test-'));
  const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      OPENLINEAR_PORT: String(PORT),
      OPENLINEAR_NO_OPEN: '1',
      OPENLINEAR_DATA_DIR: tempDir,
    },
    stdio: 'ignore',
  });

  try {
    await waitForHealth();

    const healthRes = await fetch(`${BASE}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    const allowedOrigin = 'http://localhost:5173';
    const stateGet = await fetch(`${BASE}/api/state`, {
      headers: { Origin: allowedOrigin },
    });
    assert.equal(stateGet.status, 200);
    assert.equal(stateGet.headers.get('access-control-allow-origin'), allowedOrigin);
    const initial = await stateGet.json();
    assert.ok(Array.isArray(initial.projects));
    assert.ok(Array.isArray(initial.issues));

    const foreignRes = await fetch(`${BASE}/api/state`, {
      method: 'PUT',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ projects: [], issues: [] }),
    });
    assert.equal(foreignRes.status, 403);

    const badStateRes = await fetch(`${BASE}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bad: true }),
    });
    assert.equal(badStateRes.status, 400);

    const badGistRes = await fetch(`${BASE}/api/sync/gist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gistId: '../etc/passwd', state: {} }),
    });
    assert.equal(badGistRes.status, 400);

    const nextState = {
      ...initial,
      issues: [
        ...initial.issues,
        {
          id: 'LIN-99',
          title: 'Persisted from test',
          description: '',
          status: 'todo',
          priority: 'medium',
          projectId: 'proj-1',
          labels: [],
          parentId: null,
          cycleId: null,
          comments: [],
          activity: [],
          githubRef: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };

    const putRes = await fetch(`${BASE}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextState),
    });
    assert.equal(putRes.status, 200);

    const verifyRes = await fetch(`${BASE}/api/state`);
    const persisted = await verifyRes.json();
    assert.ok(persisted.issues.some((i) => i.id === 'LIN-99'));
  } finally {
    child.kill();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
