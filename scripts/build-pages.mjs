import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'dist/pages');

execFileSync('npm', ['run', 'build', '--', '--base=/fox-client/', '--outDir', output, '--emptyOutDir'], {
  cwd: root,
  env: { ...process.env, VITE_FOX_PAGES: 'true' },
  stdio: 'inherit',
});

const entry = resolve(output, 'index.html');
for (const path of ['matchmaking', 'play']) {
  const directory = resolve(output, path);
  await mkdir(directory, { recursive: true });
  await copyFile(entry, resolve(directory, 'index.html'));
}

// The project-level 404 loads the SPA for direct review URLs.
await copyFile(entry, resolve(output, '404.html'));
