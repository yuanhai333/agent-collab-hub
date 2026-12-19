#!/usr/bin/env bash
# Start the collaboration hub (dashboard + lead monitor) on macOS / Linux.
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "[collab] Node.js 18+ is required. Please install Node.js first." >&2
  exit 1
fi
node collab-kit/launch.mjs "$@"