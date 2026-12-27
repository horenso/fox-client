#!/bin/bash
set -Eeuo pipefail
export PATH=/usr/bin:/bin
umask 077

# This file and its Compose configuration must remain root-owned.
if [[ $# != 1 || ! $1 =~ ^sha256:[a-f0-9]{64}$ ]]; then
  echo 'Expected exactly one immutable image digest.' >&2
  exit 64
fi
if [[ $EUID != 0 ]]; then
  echo 'Run through the restricted deployment account.' >&2
  exit 77
fi

state=/var/lib/fox-client
mkdir -p "$state"
exec 9>"$state/deploy.lock"
flock --wait 300 9

image="ghcr.io/horenso/fox-client@$1"
auth=$(mktemp -d "$state/registry-auth.XXXXXX")
cleanup() {
  rm -f -- "$auth/config.json"
  rmdir -- "$auth"
}
trap cleanup EXIT

# CI supplies a short-lived repository GITHUB_TOKEN over stdin, never argv.
# It is discarded after the pull; the server stores no permanent registry token.
docker --config "$auth" login ghcr.io --username horenso --password-stdin
docker --config "$auth" pull "$image"
cleanup
trap - EXIT

export FOX_CLIENT_IMAGE="$image"
compose=(docker compose --project-name fox-client --file /etc/fox-client/compose.yaml)
container=$("${compose[@]}" ps --all --quiet fox-client)
previous=
if [[ -n $container ]]; then
  previous=$(docker inspect --format '{{.Image}}' "$container")
fi

rollback() {
  local status=$?
  trap - ERR HUP INT TERM
  echo 'Deployment failed; restoring the previous image.' >&2
  if [[ -n $previous ]]; then
    export FOX_CLIENT_IMAGE="$previous"
    if "${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 90 fox-client; then
      echo 'Previous image restored.' >&2
    else
      echo 'ROLLBACK FAILED: manual intervention is required.' >&2
    fi
  else
    echo 'No previous image exists; manual intervention is required.' >&2
  fi
  exit "${status:-1}"
}
trap rollback ERR
trap 'false' HUP INT TERM

"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 90 fox-client
"${compose[@]}" exec -T fox-client node --input-type=module -e '
  for (const path of ["/health", "/", "/play", "/game/deploy-check"]) {
    const response = await fetch("http://127.0.0.1:8080" + path);
    if (!response.ok) throw Error(path + ": " + response.status);
    await response.arrayBuffer();
  }
'
curl --fail --silent --show-error --max-time 15 --retry 2 \
  --resolve fox.horenso.dev:443:88.99.250.234 \
  https://fox.horenso.dev/health | grep --fixed-strings --line-regexp '{"ok":true}'

printf '%s\n' "$previous" > "$state/previous-image"
printf '%s\n' "$image" > "$state/current-image"
trap - ERR HUP INT TERM
echo "Deployed $image successfully."
