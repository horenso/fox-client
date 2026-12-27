# Fox client

A web client for the [Fox go server](https://foxwq.com/?lang=en).

Forked from [foxwq-web](https://github.com/foxwq-web/foxwq-web.github.io).

Improvements:

- Optional 3D Go Board
- Confirm move for mobile use
- View games played on Fox

## Self-hosting

The app and its native Node proxy run together in Docker on
[fox.horenso.dev](https://fox.horenso.dev). See [DEPLOYMENT.md](DEPLOYMENT.md)
for the supported deployment method.

## Check changes locally

```sh
npm run check
```

Requires Node 24+ / npm and a running Docker installation with Compose and Buildx.
This is the same full check used by CI. It installs test dependencies and Chromium
inside a cached, pinned container; no local `npm ci` or browser setup is needed.
It checks types, unit tests, recorded games, screenshots, deployment/rollback,
scoring WASM, and the production Docker image. It never deploys or updates baselines.
