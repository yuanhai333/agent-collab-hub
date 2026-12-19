#!/usr/bin/env bash
# Stop the collaboration hub started from this folder (macOS / Linux).
cd "$(dirname "$0")"
if [ -f bus/hub.json ]; then
  PID=$(node -e "try{const j=require('./bus/hub.json');if(j.pid)console.log(j.pid)}catch(e){}" 2>/dev/null || true)
  if [ -n "$PID" ]; then
    kill "$PID" 2>/dev/null || true
    echo "[collab] Stopped hub (pid=$PID)."
  fi
fi
pkill -f "$(pwd)/collab-kit/watch.mjs" 2>/dev/null || true
pkill -f "$(pwd)/collab-kit/lead-monitor.mjs" 2>/dev/null || true
echo "[collab] Done."