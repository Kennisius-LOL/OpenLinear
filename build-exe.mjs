import fs from 'node:fs/promises';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const BUILD_DIR = path.join(__dirname, '.sea-build');
const OUT_EXE = path.join(__dirname, 'OpenLinear.exe');

async function collectAssets(dir, base = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const assets = {};
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = `${base}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(assets, await collectAssets(fullPath, relPath));
    } else {
      const buf = await fs.readFile(fullPath);
      assets[relPath] = buf.toString('base64');
    }
  }
  return assets;
}

async function main() {
  console.log('1/5 Building frontend (npm run build)...');
  execSync('npm run build', { cwd: __dirname, stdio: 'inherit' });

  await fs.rm(BUILD_DIR, { recursive: true, force: true });
  await fs.mkdir(BUILD_DIR, { recursive: true });

  console.log('2/5 Embedding dist/ assets...');
  const assets = await collectAssets(DIST_DIR);
  const assetsPath = path.join(BUILD_DIR, 'assets.mjs');
  const entryPath = path.join(BUILD_DIR, 'entry.mjs');
  const serverPath = path.join(__dirname, 'server.mjs').replace(/\\/g, '/');
  await fs.writeFile(
    assetsPath,
    `globalThis.__EMBEDDED_ASSETS__ = ${JSON.stringify(assets)};\n`,
    'utf8'
  );
  await fs.writeFile(
    entryPath,
    `import './assets.mjs';\nimport ${JSON.stringify(serverPath)};\n`,
    'utf8'
  );

  console.log('3/5 Bundling into CommonJS for Node SEA...');
  const bundlePath = path.join(BUILD_DIR, 'bundle.cjs');
  const esbuild = await import('esbuild');
  await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundlePath,
  });

  console.log('4/5 Generating Node SEA blob...');
  const blobPath = path.join(BUILD_DIR, 'sea-prep.blob');
  const seaConfigPath = path.join(BUILD_DIR, 'sea-config.json');
  await fs.writeFile(
    seaConfigPath,
    JSON.stringify({
      main: bundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
    }),
    'utf8'
  );
  execSync(`"${process.execPath}" --experimental-sea-config "${seaConfigPath}"`, {
    cwd: __dirname,
    stdio: 'inherit',
  });

  console.log('5/5 Creating OpenLinear.exe...');
  await fs.copyFile(process.execPath, OUT_EXE);

  // Patch native .ico BEFORE postject so SEA blob resources are not corrupted
  const icoPath = path.join(__dirname, 'public', 'logo.ico');
  const { rcedit } = await import('rcedit');
  await rcedit(OUT_EXE, { icon: icoPath });

  execSync(
    `npx --yes postject "${OUT_EXE}" NODE_SEA_BLOB "${blobPath}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`,
    { cwd: __dirname, stdio: 'inherit' }
  );

  // Switch PE subsystem from CONSOLE (3) to WINDOWS_GUI (2) so no terminal window opens
  const exeBuf = await fs.readFile(OUT_EXE);
  const peOffset = exeBuf.readUInt32LE(0x3c);
  const subsystemOffset = peOffset + 24 + 68;
  exeBuf.writeUInt16LE(2, subsystemOffset);
  await fs.writeFile(OUT_EXE, exeBuf);

  await fs.rm(BUILD_DIR, { recursive: true, force: true });
  console.log(`\nDone! Created ${OUT_EXE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
