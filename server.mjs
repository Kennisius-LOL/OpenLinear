import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as sea from 'node:sea';

const __dirname = typeof import.meta.url === 'string'
  ? path.dirname(fileURLToPath(import.meta.url))
  : process.cwd();
const isStandalone = Boolean(sea.isSea?.() || globalThis.__EMBEDDED_ASSETS__);
const APP_ROOT = isStandalone ? path.dirname(process.execPath) : __dirname;
const DATA_DIR = path.join(APP_ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'openlinear.json');
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.OPENLINEAR_PORT || 4177);
const autoExitEnabled = isStandalone || process.env.OPENLINEAR_AUTO_EXIT === '1';

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

function todayIsoDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400_000);
  return date.toISOString().slice(0, 10);
}

const DEFAULT_NOW = new Date().toISOString();

const DEFAULT_DATA = {
  projects: [
    {
      id: 'proj-1',
      name: 'OpenLinear',
      key: 'LIN',
      color: '#5E6AD2',
      githubRepo: 'Kennisius-LOL/OpenLinear',
    },
    { id: 'proj-2', name: 'General', key: 'GEN', color: '#26B5CE' },
  ],
  cycles: [
    {
      id: 'cycle-1',
      name: 'Cycle 1',
      startDate: todayIsoDate(0),
      endDate: todayIsoDate(14),
      status: 'active',
    },
  ],
  savedViews: [],
  issues: [
    {
      id: 'LIN-1',
      title: 'Welcome to OpenLinear — press C to create an issue',
      description: 'Local-first, keyboard-driven issue tracker. All data is saved to `data/openlinear.json`.',
      status: 'todo',
      priority: 'high',
      projectId: 'proj-1',
      labels: ['setup'],
      parentId: null,
      cycleId: 'cycle-1',
      comments: [],
      activity: [],
      githubRef: null,
      createdAt: DEFAULT_NOW,
      updatedAt: DEFAULT_NOW,
    },
    {
      id: 'LIN-2',
      title: 'Try Ctrl+K (or Cmd+K) to open the Command Palette',
      description: 'Jump between views, filter by status, or create issues from anywhere.',
      status: 'in_progress',
      priority: 'medium',
      projectId: 'proj-1',
      labels: ['ux'],
      parentId: null,
      cycleId: 'cycle-1',
      comments: [],
      activity: [],
      githubRef: null,
      createdAt: DEFAULT_NOW,
      updatedAt: DEFAULT_NOW,
    },
    {
      id: 'LIN-3',
      title: 'Use J / K to navigate and 1-5 to change status',
      description: 'Keyboard shortcuts work across both List and Board views.',
      status: 'backlog',
      priority: 'low',
      projectId: 'proj-1',
      labels: ['shortcuts'],
      parentId: null,
      cycleId: null,
      comments: [],
      activity: [],
      githubRef: null,
      createdAt: DEFAULT_NOW,
      updatedAt: DEFAULT_NOW,
    },
  ],
};

async function ensureDataFile() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, JSON.stringify(DEFAULT_DATA, null, 2), 'utf8');
  }
}

async function readData() {
  await ensureDataFile();
  const raw = await fs.readFile(DATA_FILE, 'utf8');
  return JSON.parse(raw);
}

let writeQueue = Promise.resolve();

function writeData(data) {
  const job = writeQueue.then(async () => {
    await ensureDataFile();
    const tmp = `${DATA_FILE}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmp, DATA_FILE);
  });
  writeQueue = job.catch(() => {});
  return job;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(res, status, payload, req = null) {
  const origin = req?.headers?.origin;
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

function runGh(args, timeoutMs = 20000, stdinData = null) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn('gh', args, { windowsHide: true });
    if (stdinData !== null) {
      child.stdin.write(stdinData);
      child.stdin.end();
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({ code: -1, stdout, stderr: 'gh command timed out' });
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: code ?? -1, stdout, stderr });
      }
    });
  });
}

async function launchAppWindow(url) {
  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const browserPath of edgePaths) {
    try {
      await fs.access(browserPath);
      const child = spawn(browserPath, [`--app=${url}`, '--window-size=1280,820'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      return;
    } catch {
      // Try next browser
    }
  }
  const child = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

const activeClients = new Set();
let hasEverConnected = false;
let shutdownTimer = null;

function cancelShutdown() {
  if (shutdownTimer) {
    clearTimeout(shutdownTimer);
    shutdownTimer = null;
  }
}

function scheduleShutdown(delayMs = 3000) {
  if (!autoExitEnabled || activeClients.size > 0) return;
  cancelShutdown();
  shutdownTimer = setTimeout(() => {
    if (activeClients.size === 0) {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    }
  }, delayMs);
  shutdownTimer.unref();
}

const server = http.createServer(async (req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: 'Forbidden origin' }, req);
    return;
  }

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {}, req);
    return;
  }

  if (reqPath === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      dataFile: DATA_FILE,
      standalone: isStandalone,
      autoExit: autoExitEnabled,
    }, req);
    return;
  }

  if (reqPath === '/api/events' && req.method === 'GET') {
    const sseHeaders = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    };
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      sseHeaders['Access-Control-Allow-Origin'] = origin;
    }
    res.writeHead(200, sseHeaders);
    activeClients.add(res);
    hasEverConnected = true;
    cancelShutdown();
    res.write(': connected\n\n');

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 15000);
    keepAlive.unref();

    req.on('close', () => {
      clearInterval(keepAlive);
      activeClients.delete(res);
      if (activeClients.size === 0) {
        scheduleShutdown(3000);
      }
    });
    return;
  }

  if (reqPath === '/api/client-closing' && req.method === 'POST') {
    const closeHeaders = origin && ALLOWED_ORIGINS.has(origin)
      ? { 'Access-Control-Allow-Origin': origin }
      : {};
    res.writeHead(204, closeHeaders);
    res.end();
    if (autoExitEnabled && activeClients.size <= 1) {
      cancelShutdown();
      shutdownTimer = setTimeout(() => {
        if (activeClients.size === 0) {
          server.close(() => process.exit(0));
          setTimeout(() => process.exit(0), 500).unref();
        }
      }, 3000);
      shutdownTimer.unref();
    }
    return;
  }

  if (reqPath === '/api/state' && req.method === 'GET') {
    try {
      const data = await readData();
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to read state' });
    }
    return;
  }

  if (reqPath === '/api/state' && req.method === 'PUT') {
    try {
      const body = await readJsonBody(req);
      if (!body || !Array.isArray(body.issues) || !Array.isArray(body.projects)) {
        sendJson(res, 400, { error: 'Invalid state payload: expected { projects, issues }' });
        return;
      }
      await writeData(body);
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to save state' });
    }
    return;
  }

  if (reqPath === '/api/github/status' && req.method === 'GET') {
    const result = await runGh(['auth', 'status']);
    const combined = `${result.stdout}\n${result.stderr}`;
    const available = !combined.toLowerCase().includes('enoent');
    const authenticated = result.code === 0;
    const match = combined.match(/account\s+([^\s(]+)/i);
    sendJson(res, 200, {
      available,
      authenticated,
      ...(match ? { account: match[1] } : {}),
    });
    return;
  }

  if (reqPath === '/api/github/repos' && req.method === 'GET') {
    const result = await runGh(['repo', 'list', '--limit', '40', '--json', 'nameWithOwner,isPrivate,url']);
    if (result.code !== 0) {
      sendJson(res, 500, { error: result.stderr.trim() || 'Failed to list GitHub repositories' });
      return;
    }
    try {
      const repos = JSON.parse(result.stdout);
      sendJson(res, 200, { repos });
    } catch {
      sendJson(res, 500, { error: 'Invalid JSON returned by gh repo list' });
    }
    return;
  }

  if (reqPath === '/api/github/import' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const repo = typeof body?.repo === 'string' ? body.repo.trim() : '';
      if (!REPO_PATTERN.test(repo)) {
        sendJson(res, 400, { error: 'Invalid repository format (expected owner/repo)' });
        return;
      }
      const result = await runGh([
        'issue',
        'list',
        '--repo',
        repo,
        '--state',
        'open',
        '--limit',
        '50',
        '--json',
        'number,title,body,url,labels,state',
      ]);
      if (result.code !== 0) {
        sendJson(res, 500, { error: result.stderr.trim() || 'Failed to import GitHub issues' });
        return;
      }
      const rawIssues = JSON.parse(result.stdout);
      const issues = rawIssues.map((item) => ({
        number: item.number,
        title: item.title || '',
        body: item.body || '',
        url: item.url || '',
        labels: Array.isArray(item.labels)
          ? item.labels.map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean)
          : [],
        state: String(item.state || 'open').toLowerCase() === 'closed' ? 'closed' : 'open',
      }));
      sendJson(res, 200, { issues });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'GitHub import failed' });
    }
    return;
  }

  if (reqPath === '/api/github/push' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const repo = typeof body?.repo === 'string' ? body.repo.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      const issueBody = typeof body?.body === 'string' ? body.body : '';
      if (!REPO_PATTERN.test(repo) || !title) {
        sendJson(res, 400, { error: 'Valid owner/repo and non-empty title are required' });
        return;
      }
      const result = await runGh([
        'issue',
        'create',
        '--repo',
        repo,
        '--title',
        title,
        '--body',
        issueBody,
      ]);
      if (result.code !== 0) {
        sendJson(res, 500, { error: result.stderr.trim() || 'Failed to create GitHub issue' });
        return;
      }
      const urlMatch = result.stdout.trim().match(/https?:\/\/\S+/);
      const issueUrl = urlMatch ? urlMatch[0] : '';
      const numMatch = issueUrl.match(/\/issues\/(\d+)/);
      const number = numMatch ? Number(numMatch[1]) : 0;
      sendJson(res, 200, { repo, number, url: issueUrl, state: 'open' });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'GitHub push failed' });
    }
    return;
  }

  if (reqPath === '/api/github/state' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const repo = typeof body?.repo === 'string' ? body.repo.trim() : '';
      const issueNumber = Number(body?.number);
      const nextState = body?.state === 'closed' ? 'closed' : body?.state === 'open' ? 'open' : null;
      if (!REPO_PATTERN.test(repo) || !Number.isInteger(issueNumber) || issueNumber <= 0 || !nextState) {
        sendJson(res, 400, { error: 'Valid owner/repo, positive issue number, and state ("open" | "closed") required' });
        return;
      }
      const action = nextState === 'closed' ? 'close' : 'reopen';
      const result = await runGh(['issue', action, '--repo', repo, String(issueNumber)]);
      if (result.code !== 0) {
        sendJson(res, 500, { error: result.stderr.trim() || `Failed to ${action} GitHub issue` });
        return;
      }
      sendJson(res, 200, { ok: true, state: nextState });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'GitHub state update failed' });
    }
    return;
  }

  if (reqPath === '/api/sync/gist' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const gistId = typeof body?.gistId === 'string' ? body.gistId.trim() : '';
      const pushOnly = Boolean(body?.pushOnly);
      if (gistId && !/^[a-f0-9]{10,40}$/i.test(gistId)) {
        sendJson(res, 400, { error: 'Invalid Gist ID format' });
        return;
      }

      if (!gistId) {
        const payload = JSON.stringify({
          description: 'openLinear Workspace Sync',
          public: false,
          files: {
            'openlinear-sync.json': { content: JSON.stringify(body?.state ?? {}, null, 2) },
          },
        });
        const result = await runGh(['api', '-X', 'POST', '/gists', '--input', '-'], 20000, payload);
        if (result.code !== 0) {
          sendJson(res, 500, { error: result.stderr.trim() || 'Failed to create sync Gist' });
          return;
        }
        const created = JSON.parse(result.stdout);
        sendJson(res, 200, { gistId: created.id, remoteState: null });
        return;
      }

      if (pushOnly) {
        const payload = JSON.stringify({
          files: {
            'openlinear-sync.json': { content: JSON.stringify(body?.state ?? {}, null, 2) },
          },
        });
        const result = await runGh(['api', '-X', 'PATCH', `/gists/${gistId}`, '--input', '-'], 20000, payload);
        if (result.code !== 0) {
          sendJson(res, 500, { error: result.stderr.trim() || 'Failed to update sync Gist' });
          return;
        }
        sendJson(res, 200, { gistId, ok: true });
        return;
      }

      const result = await runGh(['api', `/gists/${gistId}`]);
      if (result.code !== 0) {
        sendJson(res, 500, { error: result.stderr.trim() || 'Failed to fetch sync Gist' });
        return;
      }
      const gist = JSON.parse(result.stdout);
      const rawContent = gist?.files?.['openlinear-sync.json']?.content;
      const remoteState = rawContent ? JSON.parse(rawContent) : null;
      sendJson(res, 200, { gistId, remoteState });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Gist sync failed' });
    }
    return;
  }

  const embedded = globalThis.__EMBEDDED_ASSETS__;

  if (req.method === 'GET' && embedded) {
    const key = reqPath === '/' ? '/index.html' : reqPath;
    const asset = embedded[key] || embedded['/index.html'];
    if (asset) {
      const ext = path.extname(key);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(Buffer.from(asset, 'base64'));
      return;
    }
  }

  if (req.method === 'GET') {
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.join(DIST_DIR, rel);
    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
      return;
    } catch {
      // Fall through to 404
    }
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE' && isStandalone) {
    await launchAppWindow(`http://127.0.0.1:${PORT}`);
    process.exit(0);
  }
  console.error('[OpenLinear] Server error:', err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`[OpenLinear] Running at ${url}`);
  console.log(`[OpenLinear] Data file: ${DATA_FILE}`);
  if ((isStandalone || process.env.OPENLINEAR_OPEN === '1') && process.env.OPENLINEAR_NO_OPEN !== '1') {
    await launchAppWindow(url);
  }
  if (autoExitEnabled) {
    const orphanTimer = setTimeout(() => {
      if (!hasEverConnected && activeClients.size === 0) {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 500).unref();
      }
    }, 60000);
    orphanTimer.unref();
  }
});
