#!/bin/bash
set -euo pipefail
export PATH=/usr/bin:/bin

# Installed root-owned as /usr/local/bin/fox-client-deploy-ssh.
# The authorized key uses a forced command and disables all SSH forwarding.
if [[ ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy\ (sha256:[a-f0-9]{64})$ ]]; then
  exec /usr/bin/sudo -n /usr/local/sbin/fox-client-deploy "${BASH_REMATCH[1]}"
fi
echo 'Only "deploy sha256:<64 lowercase hex characters>" is permitted.' >&2
exit 64
