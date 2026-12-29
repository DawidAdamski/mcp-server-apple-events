#!/usr/bin/env bash
# Packs the built server with its dependencies, in the versions of
# pnpm-lock.yaml. Without them, npm would choose other versions on the Mac of
# the user, which nobody tested.
#
# Usage: scripts/pack-release.sh <empty output folder>. Run `pnpm build` first.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
out=$(cd "$1" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

cd "$root"
# The same files as in the npm package, chosen by "files" in package.json.
npm pack --ignore-scripts --silent --pack-destination "$stage" >/dev/null
tar -xzf "$stage"/apple-events-mcp-*.tgz -C "$stage"

cp pnpm-lock.yaml "$stage/package/"
cd "$stage/package"
# npm can only bundle a flat node_modules folder without links.
pnpm install --prod --frozen-lockfile --ignore-scripts --config.node-linker=hoisted
rm pnpm-lock.yaml
npm pkg set bundleDependencies=true --json
npm pack --ignore-scripts --silent --pack-destination "$stage" >/dev/null
mv "$stage"/apple-events-mcp-*.tgz "$out/apple-events-mcp.tgz"
