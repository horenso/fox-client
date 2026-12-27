import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function runTestContainer(command, args = []) {
  const manifest = readFileSync(new URL('../package.json', import.meta.url));
  const lockfile = readFileSync(new URL('../package-lock.json', import.meta.url));
  const dockerfile = readFileSync(new URL('../client/tests/visual/Dockerfile', import.meta.url));
  const { devDependencies, engines } = JSON.parse(manifest.toString());
  const runtime = `pw${devDependencies.playwright}-node${engines.node}-npm${engines.npm}`;
  const imageKey = createHash('sha256').update(runtime).update(dockerfile).digest('hex').slice(0, 20);
  const image = `foxwq-visual:${runtime}-${imageKey}`;
  const dependencyKey = createHash('sha256').update(imageKey).update(manifest).update(lockfile).digest('hex').slice(0, 20);
  const inspect = spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' });
  if (inspect.error) throw Error(`Docker is required. Start Docker and retry: ${inspect.error.message}`);
  if (inspect.status !== 0) {
    const build = spawnSync('docker', [
      'build', '--platform=linux/amd64',
      '--build-arg', `NODE_VERSION=${engines.node}`,
      '--build-arg', `NPM_VERSION=${engines.npm}`,
      '--build-arg', `PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v${devDependencies.playwright}-noble`,
      '--tag', image, '-',
    ], { input: dockerfile, stdio: ['pipe', 'inherit', 'inherit'] });
    if (build.error || build.status !== 0) throw Error(`Test image build failed: ${build.error?.message ?? build.status}`);
  }
  // Docker work stays on the host: no Docker socket or privileged nested daemon
  // is exposed to the browser. Native host dependencies are never overwritten.
  const result = spawnSync('docker', [
    'run', '--rm', '--init', '--ipc=host', '--platform=linux/amd64',
    '--mount', `type=bind,source=${root},target=/workspace`,
    '--mount', `type=volume,source=foxwq-visual-deps-${dependencyKey},target=/workspace/node_modules,volume-nocopy`,
    '--mount', 'type=volume,source=foxwq-visual-npm,target=/root/.npm',
    '--workdir', '/workspace',
    '--env', `TEST_OWNER=${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
    '--env', 'CI=1',
    '--env', `VISUAL_WORKERS=${process.env.VISUAL_WORKERS || 3}`,
    '--env', 'npm_config_update_notifier=false',
    image, 'bash', '-e', '-c', `
      trap 'chown -R "$TEST_OWNER" client/dist client/tests/visual/results client/tests/visual/baselines client/tests/integration/fixtures 2>/dev/null || true' EXIT
      git config --global --add safe.directory /workspace
      (
        flock 9
        if [ ! -f node_modules/.foxwq-visual-ready ]; then
          npm ci --prefer-offline --no-audit --no-fund
          touch node_modules/.foxwq-visual-ready
        fi
      ) 9>/root/.npm/visual-${dependencyKey}.lock
      "$@"
    `, '--', command, ...args,
  ], { stdio: 'inherit' });
  if (result.error) throw Error(`Could not start test container: ${result.error.message}`);
  return result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = runTestContainer(process.argv[2] ?? 'npm', process.argv.slice(3)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
