import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const api = spawn(process.execPath, ['server.mjs'], { stdio: 'inherit' });
const vite = spawn(npmCmd, ['run', 'dev:vite'], { stdio: 'inherit' });

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  api.kill();
  vite.kill();
  process.exit(code);
}

api.on('exit', (code) => shutdown(code ?? 0));
vite.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
