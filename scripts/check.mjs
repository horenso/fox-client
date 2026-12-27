import { spawnSync } from 'node:child_process';
import { runTestContainer, root } from './test-container.mjs';

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw Error(`${command}: ${result.error.message}`);
  if (result.status !== 0) throw Error(`${command} failed (${result.status ?? result.signal}).`);
}

try {
  if (process.argv.length > 2) throw Error('Usage: npm run check (does not update test baselines)');
  console.log('\nChecking Docker and Compose...');
  run('docker', ['info', '--format', 'Docker server: {{.ServerVersion}}']);
  run('docker', ['compose', 'version']);
  console.log('\nChecking deployment restrictions and rollback...');
  run(process.execPath, ['--test', 'deploy/tests/deployment.test.mjs']);
  console.log('\nChecking the canonical scoring WASM...');
  run(process.execPath, ['score-estimator/scripts/build-docker.ts', '--check']);
  console.log('\nRunning type, unit, replay, visual and build checks in the pinned browser container...');
  const status = runTestContainer('bash', ['-e', '-o', 'pipefail', '-c', `
    npm run typecheck
    npm run test:unit
    npm run test:integration -- --ci
    npm run test:visual:run
    npm run build
  `]);
  if (status !== 0) throw Error('Test checks failed. See the output above; no baselines were updated.');
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
  const sha = process.env.CLIENT_BUILD_SHA || (revision.status === 0 ? revision.stdout.trim() : 'unknown');
  console.log('\nBuilding and smoke-testing the production image...');
  run('docker', ['build', '--platform', 'linux/amd64', '--build-arg', `CLIENT_BUILD_SHA=${sha}`, '--tag', 'fox-client:local', '.']);
  run('docker', ['run', '--rm', '--platform', 'linux/amd64', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges', 'fox-client:local', 'node', '--input-type=module', '-e', `
      import { createApp } from './server.mjs';
      import { once } from 'node:events';
      const app = createApp({
        token: 'a'.repeat(43), origins: ['https://fox.horenso.dev'],
        targets: ['43.132.13.39:10000'],
      });
      app.server.listen(8080, '127.0.0.1');
      await once(app.server, 'listening');
      try {
        for (const path of ['/health', '/', '/play', '/game/deploy-check']) {
          const response = await fetch('http://127.0.0.1:8080' + path);
          if (!response.ok) throw Error(path + ': ' + response.status);
          if (path === '/health') {
            if ((await response.json()).ok !== true) throw Error('Unhealthy server');
          } else await response.arrayBuffer();
          console.log(path + ' OK');
        }
      } finally { app.close(); }
    `]);
  console.log('\nAll checks passed. The verified image is fox-client:local.');
} catch (error) {
  console.error('\n' + error.message);
  process.exitCode = 1;
}
