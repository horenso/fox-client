# Docker deployment on Dumbo2

The Docker service serves the built Vite client, a native Node WebSocket-to-TCP
proxy, and the authenticated Fox history relay. This is the only supported
production backend deployment method.

## Production

- URL: https://fox.horenso.dev
- DNS: Namecheap A record `fox` → `88.99.250.234`.
- Source/build directory: `/home/jannis/fox-client` on `ssh dumbo2`.
- Automated deployment config: `/etc/fox-client/compose.yaml` (root-owned).
- Docker Compose service: `fox-client`, internal port 8080.
- Network: existing external `caddy-net`; no host port is published.
- Dumbo2 Caddy site:

  ```caddy
  fox.horenso.dev {
      encode zstd gzip
      reverse_proxy fox-client:8080
  }
  ```

Public HTTP/HTTPS must be routed from Explorer200's HAProxy to Dumbo2's Caddy
(HTTP 7280 / HTTPS 7243). Caddy obtains and renews the HTTPS certificate.
The existing routing already covers `fox.horenso.dev`; no Explorer200 changes
were needed. Do not expose Caddy's admin API.

The shared Caddy config is
`/home/marcel/docker-service-config/caddy/conf/Caddyfile`. A pre-deployment
backup is stored alongside it as `Caddyfile.before-fox-20261227`.
Validate the config before reloading:

```sh
docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

## Automatic deployment

Push to `main`. The **Verify and deploy** GitHub Actions workflow:

1. Runs `npm run check`, exactly the same command used locally.
2. Publishes the exact smoke-tested image to `ghcr.io/horenso/fox-client:<commit-sha>`.
3. Connects to Dumbo2 as `fox-deploy`, selecting the image by immutable digest.
4. Waits for container health, checks SPA routes, and verifies public HTTPS health.
5. Restores the previous local image if rollout or health verification fails.

The workflow can also be started manually on `main` from the Actions tab. Failing
verification blocks publishing and deployment; no checks are skipped.

### Credentials and restrictions

- Environment secret: `DUMBO2_DEPLOY_SSH_KEY` in the repository's `production`
  environment, whose deployment policy permits only the `main` branch.
- Server: `88.99.250.234`, SSH port `20722`; host key pinned in
  `.github/deploy_known_hosts` under the alias `fox-dumbo2`.
- The key accepts only `deploy sha256:<64 lowercase hex characters>`. Shell,
  SFTP, PTY, and all SSH forwarding are disabled.
- `fox-deploy` has no Docker-group membership. Its only sudo permission is the
  root-owned `/usr/local/sbin/fox-client-deploy`, installed from `deploy/deploy.sh`.
- Production Compose configuration is root-owned; CI cannot alter mounts,
  privileges, or other services. Runtime settings in `deploy/compose.yaml` and
  `compose.yaml` are compared by `npm run test:deploy`.
- The repository-scoped, short-lived `GITHUB_TOKEN` authenticates each GHCR pull
  over SSH stdin. Registry credentials are root-only and deleted immediately after
  the pull; no permanent registry password is stored on Dumbo2.
- Concurrent deployments are serialized in Actions and by a server-side lock.

Deployment state is kept in `/var/lib/fox-client/current-image` and
`/var/lib/fox-client/previous-image`. The previous image is retained for rollback;
do not prune it while a deployment is in progress.

To inspect production:

```sh
image=$(sudo cat /var/lib/fox-client/current-image)
sudo env FOX_CLIENT_IMAGE="$image" docker compose --project-name fox-client \
  --file /etc/fox-client/compose.yaml ps
sudo env FOX_CLIENT_IMAGE="$image" docker compose --project-name fox-client \
  --file /etc/fox-client/compose.yaml logs --tail=100
```

Changing the deployment scripts or production runtime configuration requires an
administrator to review and reinstall the corresponding root-owned files from
`deploy/`; a regular image push cannot modify them.

## Manual source build

As an administrator fallback, copy the source (excluding `.git`, `node_modules`,
credentials, and build outputs) to the source directory, then run there:

```sh
CLIENT_BUILD_SHA=<source-git-sha> docker compose --project-name fox-client up -d --build
docker compose ps
docker compose logs --tail=100
```

The image uses Node 26, runs as a non-root user with a read-only filesystem,
and has health checks, bounded logs, and restart/resource limits.

The build sets `VITE_FOX_PROXY_URL=wss://fox.horenso.dev/proxy`. Changing domains
requires updating this value in `Dockerfile` and `ALLOWED_ORIGINS` in `compose.yaml`.
`PROXY_TOKEN` is a public application token bundled in the client, not a private
credential. Origin and exact Fox destination allowlists prevent using this
service as an unrestricted TCP relay. Logs contain connection metadata, not
account credentials, game packets, or history query strings.

## Verification

```sh
npm run check
curl --fail https://fox.horenso.dev/health
```

Verify login and gameplay with your own Fox account in the browser after
deployment. Health checks alone do not validate Fox authentication or gameplay.


## Alternate GitHub Pages frontend

The static client at https://horenso.github.io/fox/ uses the same WebSocket
proxy and history relay at https://fox.horenso.dev. The production proxy admits
the exact Pages origin when its runtime configuration enables the primary
production origin. It still checks the application token and Fox destinations. The Pages build disables saved
Fox passwords because the Pages origin hosts other projects.

The Hetzner build exposes its source revision at
https://fox.horenso.dev/release.json. The **Sync Fox Client** workflow in
`horenso/horenso.github.io` checks that revision every ten minutes and publishes
its Pages build when the revision changes. It can also be started manually.
GitHub schedules can be delayed. Pages continues serving its previous release
while a Hetzner deployment is pending or unavailable.

For a manual refresh, run `npm run build:pages` from the revision deployed
to Hetzner and publish `dist/pages/fox/` in the `fox/` directory of
`horenso/horenso.github.io`. Copy `dist/pages/404.html` to the Pages root so
links to game reviews work. It handles Fox review URLs and leaves a normal
404 page for other missing routes.
