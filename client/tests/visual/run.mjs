import { runTestContainer } from '../../../scripts/test-container.mjs';

try {
  process.exitCode = runTestContainer('npm', ['run', 'test:visual:run', '--', ...process.argv.slice(2)]);
  if (process.exitCode !== 0) {
    console.error('\nReview screenshot differences in client/tests/visual/results/.');
    console.error('To accept reviewed visual changes: npm run test:visual -- --update-snapshots');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
