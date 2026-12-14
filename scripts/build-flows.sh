#!/usr/bin/env bash
# Builds mark7/flows:<tag>: Activepieces Community Edition (MIT) rebuilt with Mark7 name, colour and logos.
# Usage: ./scripts/build-flows.sh [activepieces-tag]      default tag 0.95.0
# Optional: SRC_DIR=/path/to/existing/checkout ./scripts/build-flows.sh  (skips download)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
TAG=${1:-0.95.0}
WORK=${WORK_DIR:-$ROOT/.build}
mkdir -p "$WORK"

if [ -z "${SRC_DIR:-}" ]; then
  SRC_DIR="$WORK/activepieces-$TAG"
  if [ ! -d "$SRC_DIR" ]; then
    echo "Downloading Activepieces $TAG source..."
    curl -fsSL "https://codeload.github.com/activepieces/activepieces/tar.gz/refs/tags/$TAG" | tar -xz -C "$WORK"
  fi
fi

"$ROOT/scripts/patch-flows-brand.sh" "$SRC_DIR"

if [ "${PATCH_ONLY:-0}" = "1" ]; then echo "PATCH_ONLY=1, skipping docker build."; exit 0; fi
echo "Building mark7/flows:$TAG (10-20 min)..."
docker build -t "mark7/flows:$TAG" "$SRC_DIR"
echo "Built mark7/flows:$TAG"
