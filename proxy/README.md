# Native proxy server

The Node server in `src/server.mjs` serves the built client and provides:

- `/proxy`: authenticated binary WebSocket-to-TCP relay to allowlisted Fox destinations.
- `/fox/chessbook/TXWQFetchChessList`: authenticated HTTP relay to a fixed Fox history endpoint.
- `/health`: health check without connecting to Fox.
- SPA fallback for extensionless client routes.

Production runs in Docker. See [DEPLOYMENT.md](../DEPLOYMENT.md) for configuration,
deployment, and Caddy routing.

## Local development

Run Vite in one terminal and the native server in another. Set the following
environment variables before `npm run proxy:dev`:

```sh
export PROXY_TOKEN=NV7Uabi5t02dStW9gW4TAc2mhUWkGgLGQdXh1-kTUuU
export ALLOWED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173
export ALLOWED_TARGETS=43.132.13.39:10000,119.91.247.46:3001,134.175.158.86:8000
npm run proxy:dev
```

Set `VITE_FOX_PROXY_URL=ws://127.0.0.1:8080/proxy` in `.env.local`, then start or
restart `npm run dev`. The application token must match `client/src/proxy.ts`;
it is bundled with the client and is not a private user credential.

The history relay forwards the signed-in client's query unchanged to
`https://newframe.foxwq.com/chessbook/TXWQFetchChessList`. It does not generate
credentials or make guest requests. Both relay routes enforce the configured
origin and application token; TCP destinations must match the exact allowlist.

## Connection diagnostics

Browser network-log entries and server lifecycle records share a random
`connectionId`. Inspect records with:

```sh
docker compose logs --tail=100 fox-client
```

Events include `proxy_connecting`, `proxy_open`, and `proxy_closed`, with transfer
counts, elapsed time, closure initiator, and concrete TCP errors. Logs exclude
credentials, protocol headers, full URLs, and game bytes.

## Verification

```sh
npm run test:proxy
npm run typecheck
```
