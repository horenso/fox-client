# Visual regression coverage

Run `npm run check` for the full CI check, or `npm run test:visual` for just this suite.
The runner uses the pinned
Docker image, Chromium, fonts and viewport sizes used in CI. Desktop and mobile
screenshots compare with zero pixel tolerance. Local and CI runs use three workers;
set `VISUAL_WORKERS=N` to override.

The suite renders the 19 screens in the app's Dev menu, once per project
(`?dev-screen=<id>`). Each test also checks the screen's key layout invariants
before comparing its full-page screenshot. The index in
`client/tests/visual/baselines/desktop/README.md` (and `mobile/README.md`)
lists the covered screens. Archived previews redirect to
`/game/<encoded-game-id>?dev-screen=<id>`; no preview requires Fox
credentials or an external game-record request.

The coordinate-layout preview explicitly selects 2D mode to exercise fixed SVG
gutters. Other board screenshots wait for the default 3D canvas to finish rendering.
Delayed-resignation checks pause browser time before resigning so machine speed
cannot turn a pending reply into an already-completed one.

Behavioral and integration coverage lives in the unit tests
(`npm run test:unit`) and the recorded-session replays
(`npm run test:integration`).

## Updating baselines

After reviewing an intentional visual change, run:

```sh
npm run test:visual -- --update-snapshots
```

Inspect the changed PNGs and run the same command without
`--update-snapshots` to verify it. Use the Docker runner for baseline updates;
native browser fonts can produce different pixels. Failed comparisons and page
snapshots are written under `client/tests/visual/results/`.

All dev lobby tables share the lobby responses from the final login session in `fox-network-log-20261108T2159.json`. `client/src/dev-lobby-recording.json` contains only the corresponding broadcast list, online-player list and classic PC directory page messages from that network recording; previews replay them through the production decoders.
