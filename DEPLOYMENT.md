# Docker deployment on Dumbo2

The Docker service serves the built Vite client, a native Node WebSocket-to-TCP
proxy, and the authenticated Fox history relay. This is the only supported
production deployment method.

## Production

- URL: https://fox.horenso.dev
- DNS: Namecheap A record `fox` → `88.99.250.234`.
- Server directory: `/home/jannis/fox-client` on `ssh dumbo2`.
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

## Build and update

Copy the source (excluding `.git`, `node_modules`, credentials, and build outputs)
to the server directory, then run there:

```sh
CLIENT_BUILD_SHA=<source-git-sha> docker compose up -d --build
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
node --import tsx --test proxy/tests/server.test.mjs
npm run test:unit
curl --fail https://fox.horenso.dev/health
```

Verify login and gameplay with your own Fox account in the browser after
deployment. Health checks alone do not validate Fox authentication or gameplay.
