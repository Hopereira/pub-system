#!/usr/bin/env bash
set -eo pipefail

umask 077

[[ -n "$SSH_PRIVATE_KEY" ]] || { echo "SSH_PRIVATE_KEY is required" >&2; exit 1; }
[[ -n "$SSH_HOST" ]] || { echo "SSH_HOST is required" >&2; exit 1; }
[[ -n "$SSH_USER" ]] || { echo "SSH_USER is required" >&2; exit 1; }
[[ -n "$ORACLE_KNOWN_HOSTS" ]] || { echo "ORACLE_KNOWN_HOSTS is required" >&2; exit 1; }

[[ "$SSH_USER" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || {
    echo "SSH_USER contains unsupported characters" >&2
    exit 1
}
[[ "$SSH_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || {
    echo "SSH_HOST contains unsupported characters" >&2
    exit 1
}

SSH_DIR="$HOME/.ssh"
mkdir -p "$SSH_DIR"
chmod 700 "$SSH_DIR"
printf '%s\n' "$ORACLE_KNOWN_HOSTS" > "$SSH_DIR/known_hosts"
chmod 600 "$SSH_DIR/known_hosts"

if ! ssh-keygen -F "$SSH_HOST" -f "$SSH_DIR/known_hosts" >/dev/null 2>&1; then
    echo "ORACLE_KNOWN_HOSTS has no pin for SSH_HOST" >&2
    exit 1
fi

# Do not materialize the private key until the pinned host entry has been verified.
printf '%s\n' "$SSH_PRIVATE_KEY" > "$SSH_DIR/deploy_key"
chmod 600 "$SSH_DIR/deploy_key"
