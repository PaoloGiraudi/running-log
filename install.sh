#!/bin/sh
# One-command runs tracker installer.
#
#   curl -fsSL https://raw.githubusercontent.com/PaoloGiraudi/running-log/main/install.sh | sh
#   ./install.sh                 # from a checkout
#   ./install.sh my-runs         # custom target directory
#   ./install.sh --cloud         # provision Cloudflare/Access instead of local run
#
# A remote install clones the repository so ./tracker.sh update can fast-forward
# it later. Running it from a checkout configures that clone in place. No npm
# publication.

set -eu

command -v node >/dev/null 2>&1 || {
  echo "Node 22+ is required. Install it, then run this command again." >&2
  exit 1
}

REPO="${RUNS_TRACKER_REPO:-https://github.com/PaoloGiraudi/running-log}"
# Empty means "the repository's default branch". Set RUNS_TRACKER_REF to pin a
# branch or tag.
REF="${RUNS_TRACKER_REF:-}"
origin=$(pwd)
TARGET="${RUNS_TRACKER_DIR:-}"

if [ "$#" -gt 0 ]; then
  case "$1" in
    -*) ;;
    *)
      TARGET="$1"
      shift
      ;;
  esac
fi

if [ -n "$TARGET" ]; then
  case "$TARGET" in
    /*) ;;
    *) TARGET="$origin/$TARGET" ;;
  esac
fi

# When piped from curl, $0 is just "sh"/"bash" rather than a script file. Do
# not mistake the caller's current directory for the install script's folder.
if [ -f "$0" ]; then
  script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd 2>/dev/null || pwd)
else
  script_dir=""
fi

# Running ./install.sh inside an already standalone clone configures that clone
# in place rather than nesting another copy.
if [ -n "$script_dir" ] && [ -z "$TARGET" ] && [ -f "$script_dir/scripts/install.mjs" ]; then
  if node -e 'const p=require(process.argv[1]); process.exit(["running-log","runs-tracker"].includes(p.name) ? 0 : 1)' \
    "$script_dir/package.json" 2>/dev/null; then
    cd "$script_dir"
    if [ -r /dev/tty ] && (: < /dev/tty) 2>/dev/null; then
      exec node scripts/install.mjs "$@" < /dev/tty
    fi
    exec node scripts/install.mjs "$@"
  fi
fi

# Development path: produce a runs-only scaffold from this checker's
# packages/create-runs-tracker tool.
if [ -n "$script_dir" ] && [ -f "$script_dir/packages/create-runs-tracker/index.mjs" ]; then
  src="$script_dir"
  if [ -z "$TARGET" ]; then cd "$(dirname "$src")"; fi
  if [ -n "$TARGET" ]; then set -- "$TARGET" "$@"; fi
  if [ -r /dev/tty ] && (: < /dev/tty) 2>/dev/null; then
    exec node "$src/packages/create-runs-tracker/index.mjs" "$@" < /dev/tty
  fi
  exec node "$src/packages/create-runs-tracker/index.mjs" "$@"
fi

# Curl entry point: clone instead of downloading a tarball so updates retain
# ordinary Git history and an origin remote.
command -v git >/dev/null 2>&1 || {
  echo "Git is required. Install it, then run this command again." >&2
  exit 1
}
TARGET="${TARGET:-$origin/running-log}"

if [ -e "$TARGET" ] && [ ! -d "$TARGET" ]; then
  echo "$TARGET exists and is not a directory." >&2
  exit 1
fi
if [ -d "$TARGET" ] && [ -n "$(ls -A "$TARGET")" ]; then
  if [ -f "$TARGET/tracker.sh" ]; then
    echo "$TARGET is already installed. Run: cd $TARGET && ./tracker.sh update" >&2
  else
    echo "$TARGET is not empty. Choose another directory; nothing was overwritten." >&2
  fi
  exit 1
fi

echo "Cloning the runs tracker..."
if [ -n "$REF" ]; then
  git clone --branch "$REF" --single-branch "$REPO" "$TARGET"
else
  git clone --single-branch "$REPO" "$TARGET"
fi

cd "$TARGET"
if [ ! -f scripts/install.mjs ]; then
  echo "This repository is not a standalone Running Log installation." >&2
  exit 1
fi

if [ -r /dev/tty ] && (: < /dev/tty) 2>/dev/null; then
  exec node scripts/install.mjs "$@" < /dev/tty
fi
exec node scripts/install.mjs "$@"
