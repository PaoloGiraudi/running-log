#!/bin/sh
# Local command for a Git-based Running Log installation.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$SCRIPT_DIR/scripts/tracker.mjs" "$@"
