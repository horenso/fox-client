import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('deployment scripts reject extra arguments and shell injection before doing any work', () => {
  for (const script of ['deploy/deploy.sh', 'deploy/ssh-dispatch.sh']) {
    const syntax = spawnSync('bash', ['-n', script], { cwd: root, encoding: 'utf8' });
    assert.equal(syntax.status, 0, syntax.stderr);
  }
  for (const command of ['', 'id', 'deploy latest', 'deploy sha256:abc',
    `deploy sha256:${'a'.repeat(64)}; id`, `deploy sha256:${'a'.repeat(64)}\nid`,
    `deploy sha256:${'A'.repeat(64)}`, `deploy sha256:${'a'.repeat(64)} extra`]) {
    const result = spawnSync('bash', ['deploy/ssh-dispatch.sh'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, SSH_ORIGINAL_COMMAND: command },
    });
    assert.equal(result.status, 64, command);
    assert.match(result.stderr, /Only "deploy/);
  }
  for (const args of [[], ['latest'], ['sha256:abc'], [`sha256:${'a'.repeat(64)}`, 'extra']]) {
    const result = spawnSync('bash', ['deploy/deploy.sh', ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 64, args.join(' '));
    assert.match(result.stderr, /Expected exactly one immutable image digest/);
  }
});

test('root-owned production Compose preserves the source runtime restrictions', () => {
  const config = file => {
    const result = spawnSync('docker', ['compose', '--project-name', 'fox-client', '--file', file, 'config', '--format', 'json'], {
      cwd: root, encoding: 'utf8',
      env: { ...process.env, FOX_CLIENT_IMAGE: `ghcr.io/horenso/fox-client@sha256:${'a'.repeat(64)}` },
    });
    assert.equal(result.status, 0, result.stderr);
    const { build, ...runtime } = JSON.parse(result.stdout).services['fox-client'];
    return runtime;
  };
  assert.deepEqual(config('deploy/compose.yaml'), config('compose.yaml'));
});

test('deployment rolls back failed container and public health checks without retaining registry credentials', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fox-deploy-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bin = join(directory, 'bin'), state = join(directory, 'state');
  await mkdir(bin); await mkdir(state);
  const previous = `sha256:${'b'.repeat(64)}`, digest = `sha256:${'a'.repeat(64)}`;
  const image = `ghcr.io/horenso/fox-client@${digest}`;
  const trace = join(directory, 'calls.jsonl');
  let script = await readFile(join(root, 'deploy/deploy.sh'), 'utf8');
  // Isolate OS paths, the root check and the Linux lock primitive; run the actual
  // rollout/trap logic without needing root or a native flock command on macOS.
  assert.ok(script.includes('if [[ $EUID != 0 ]]; then'));
  assert.ok(script.includes('flock --wait 300 9'));
  script = script.replace('if [[ $EUID != 0 ]]; then', 'if [[ 0 != 0 ]]; then')
    .replace('flock --wait 300 9', ': # The production lock is not needed in this isolated fixture.')
    .replace('export PATH=/usr/bin:/bin', `export PATH=${JSON.stringify(bin)}:/usr/bin:/bin`)
    .replace('state=/var/lib/fox-client', `state=${JSON.stringify(state)}`);
  const scriptPath = join(directory, 'deploy.sh');
  await writeFile(scriptPath, script);
  await writeFile(join(bin, 'docker'), `#!${process.execPath}
import fs from 'node:fs';
const args = process.argv.slice(2);
fs.appendFileSync(process.env.TEST_TRACE, JSON.stringify({args, image: process.env.FOX_CLIENT_IMAGE}) + '\\n');
if (args.includes('login')) {
  fs.readFileSync(0);
  fs.writeFileSync(args[1] + '/config.json', '{"auths":{"test":"temporary"}}');
} else if (args.includes('pull')) {
  if (process.env.TEST_MODE === 'pull-failure') process.exit(1);
} else if (args.includes('ps')) {
  console.log('previous-container');
} else if (args.includes('inspect')) {
  console.log(${JSON.stringify(previous)});
} else if (args.includes('up')) {
  if (process.env.TEST_MODE === 'container-failure' && process.env.FOX_CLIENT_IMAGE !== ${JSON.stringify(previous)}) process.exit(1);
}
`, { mode: 0o755 });
  await writeFile(join(bin, 'curl'), `#!${process.execPath}
if (process.env.TEST_MODE === 'public-failure') process.exit(22);
console.log('{"ok":true}');
`, { mode: 0o755 });
  for (const mode of ['success', 'container-failure', 'public-failure', 'pull-failure']) {
    await writeFile(trace, '');
    const result = spawnSync('bash', [scriptPath, digest], {
      cwd: root, encoding: 'utf8', input: 'short-lived-test-token\n',
      env: { ...process.env, TEST_TRACE: trace, TEST_MODE: mode },
    });
    const calls = (await readFile(trace, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const updates = calls.filter(call => call.args.includes('up'));
    if (mode === 'success') {
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(updates.map(call => call.image), [image]);
      assert.equal((await readFile(join(state, 'current-image'), 'utf8')).trim(), image);
      assert.equal((await readFile(join(state, 'previous-image'), 'utf8')).trim(), previous);
    } else {
      assert.notEqual(result.status, 0, mode);
      assert.deepEqual(updates.map(call => call.image), mode === 'pull-failure' ? [] : [image, previous], mode);
      if (mode !== 'pull-failure') assert.match(result.stderr, /Previous image restored/);
    }
    assert.equal((await readdir(state)).some(name => name.startsWith('registry-auth.')), false);
  }
});
