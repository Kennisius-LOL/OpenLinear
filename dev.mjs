import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const api = spawn(process.execPath, ['server.mjs'], { stdio: 'inherit' });
const vite = spawn(npmCmd, ['run', 'dev:vite'], { stdio: 'inherit' });

function shutdown() {
  api.kill();
  vite.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
