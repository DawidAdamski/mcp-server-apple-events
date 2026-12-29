# Development

The server is written in TypeScript and runs on Node.js. It starts a small Swift program, `bin/event`, built from [`helper/`](../helper), for every read and write in Reminders and Calendar through Apple's EventKit. [CLAUDE.md](../CLAUDE.md) describes the code structure, and [the design documents](designs/README.md) explain the decisions behind version 2.

## Build from source

You need a Mac with Apple silicon, macOS 14 or later, Node.js 20 or later, pnpm, and the Xcode Command Line Tools with Swift 6.3 or later.

```bash
git clone https://github.com/DawidAdamski/mcp-server-apple-events.git
cd mcp-server-apple-events
pnpm install && pnpm build
```

Then use `dist/index.js` of the clone in your client.

## Commands

```bash
pnpm install        # postinstall builds bin/event from helper/ on macOS
pnpm build          # TypeScript + Swift helper
pnpm test           # Jest suite: repositories, schemas, build script, prompt templates
pnpm test:helper    # Swift tests of the helper; open no private data
pnpm lint           # Biome, ESLint and TypeScript
```

The CLI entry point walks up to ten directories to find `package.json`, so the server can start from nested paths (e.g. `dist/` or editor task runners) without losing `bin/event`. Keep the manifest reachable within that depth if you customize the folder layout.

## Release

Set the version in `package.json`, then push a tag with the same version, such as `v2.0.0`. The **Release** workflow builds and tests the package on macOS, and publishes it as a GitHub release. A version with a hyphen, such as `2.0.0-alpha.0`, becomes a prerelease. Nothing goes to npm.

## Review a macOS PR build

The **macOS package checks** workflow builds the PR head. It tests a local npm
installation without opening personal calendars or reminders. The downloadable
artifact is an ad-hoc signed test build and expires after seven days.

After unpacking the Actions artifact into a new directory, compare the
commit in `SOURCES.txt` with the reviewed revision. Verify the checksums
against the workflow log before using the binary. These checks establish file
integrity only. Review the PR before running any downloaded code.

```bash
tar -xzf apple-events-mcp.tgz package/bin/event
shasum -a 256 -c SHA256SUMS
lipo -archs package/bin/event
codesign --verify --strict --all-architectures package/bin/event
```

## Scripts

- `pnpm build` — TypeScript + Swift helper (required before running from source)
- `pnpm build:ts` — TypeScript only
- `pnpm build:event` — Swift helper only (`helper/` → `bin/event`)
- `pnpm test:helper` — Swift tests of the helper
- `pnpm build:release` — build plus notarization (release packaging)
- `pnpm test` / `pnpm test:ci` — Jest suite / with coverage
- `pnpm lint` — Biome format/fix, ESLint and TypeScript type check
- `pnpm test:evals` — tests of the evaluation tasks
- `pnpm eval --label <name>` — run the tasks with a real model (costs money)
- `pnpm check` — lint + tests with coverage
