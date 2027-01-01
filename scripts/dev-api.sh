#!/bin/sh
set -eu
pid=
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
}
trap 'cleanup; exit 0' INT TERM
trap cleanup EXIT
fingerprint() {
  find . ../server -type f \( -name '*.go' -o -name go.mod -o -name go.sum \) -exec sha256sum {} \; | sort | sha256sum
}
previous=
while :; do
  current=$(fingerprint)
  if [ "$current" != "$previous" ]; then
    previous=$current
    echo "Building API..."
    if go build -o /tmp/note-atlas-next .; then
      cleanup
      mv /tmp/note-atlas-next /tmp/note-atlas-dev
      /tmp/note-atlas-dev &
      pid=$!
    else
      echo "Build failed; waiting for source changes."
    fi
  fi
  sleep 2
done
