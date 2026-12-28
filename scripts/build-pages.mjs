import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'dist/pages');
const site = resolve(output, 'fox');
const reviewRoute = String.raw`^/fox/game/[A-Za-z0-9_-]+/?$`;

execFileSync('npm', ['run', 'build', '--', '--base=/fox/', '--outDir', site, '--emptyOutDir'], {
  cwd: root,
  env: { ...process.env, VITE_FOX_PAGES: 'true' },
  stdio: 'inherit',
});

const entry = resolve(site, 'index.html');
const html = await readFile(entry, 'utf8');
await writeFile(entry, html.replace('<head>', `<head><script>
  const url = new URL(location.href);
  const path = url.searchParams.get("pagesReview");
  if (path && new RegExp(${JSON.stringify(reviewRoute)}).test(path)) {
    url.searchParams.delete("pagesReview");
    url.pathname = path;
    history.replaceState(null, "", url);
  }
</script>`));

for (const path of ['matchmaking', 'play']) {
  const directory = resolve(site, path);
  await mkdir(directory, { recursive: true });
  await copyFile(entry, resolve(directory, 'index.html'));
}

// Pages serves the user site's root 404 for review bookmarks with dynamic IDs.
await writeFile(resolve(output, '404.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Page not found</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>
  const url = new URL(location.href);
  if (new RegExp(${JSON.stringify(reviewRoute)}).test(url.pathname)) {
    url.searchParams.set("pagesReview", url.pathname);
    url.pathname = "/fox/";
    location.replace(url);
  }
</script></head><body>
<h1>Page not found</h1><p><a href="/">Back to the home page</a></p>
</body></html>
`);
console.log(`Pages frontend ready in ${output}`);
