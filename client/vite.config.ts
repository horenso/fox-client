import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolveBuildSha } from './src/build-metadata.ts';

const gitSha = resolveBuildSha();


export default defineConfig({
  plugins: [{
    name: 'release-metadata',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'release.json', source: JSON.stringify({ gitSha }) + '\n' });
    },
  }],
  // Dev screens load lazy chunks with their own bare imports. Scanning all
  // sources optimizes them up front instead of reloading open pages mid-test.
  optimizeDeps: { entries: ['index.html', 'src/**/*.{ts,tsx}'] },
  worker: { rollupOptions: { output: {
    inlineDynamicImports: true,
    entryFileNames: 'assets/[name]-[hash].js',
  } } },
  root: import.meta.dirname,
  base: "/",
  envDir: fileURLToPath(new URL('../', import.meta.url)),
  define: {
    __CLIENT_BUILD__: JSON.stringify({ gitSha })
  },
  server: {
    fs: {
      allow: [
        import.meta.dirname,
        fileURLToPath(new URL('../score-estimator/src', import.meta.url)),
        fileURLToPath(new URL('../score-estimator/artifacts', import.meta.url)),
        fileURLToPath(new URL('../node_modules', import.meta.url))
      ],

      deny: ['.env', '.env.*', '**/.git/**', '**/*.{crt,pem}', '**/creds', '**/creds.*', '**/analysis/live/**']
    }
  }
});
