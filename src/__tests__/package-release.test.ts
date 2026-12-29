import { readFileSync } from 'node:fs';
import path from 'node:path';

const packageJsonPath = path.resolve(process.cwd(), 'package.json');
const releaseWorkflowPath = path.resolve(
  process.cwd(),
  '.github/workflows/release.yml',
);

describe('release package contents', () => {
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  const releaseWorkflow = readFileSync(releaseWorkflowPath, 'utf8');

  it('cannot be published to npm from this fork', () => {
    expect(packageJson.private).toBe(true);
    expect(releaseWorkflow).not.toMatch(/npm publish|id-token/);
  });

  it('ships the pre-built event binary and its source-build fallback', () => {
    expect(packageJson.files).toContain('bin/event');
    expect(packageJson.files).toContain('scripts/postinstall.mjs');
    expect(packageJson.files).toContain('scripts/build-event.mjs');
  });

  it('does not distribute the responsibility-disclaim helper or its source', () => {
    expect(packageJson.files).not.toContain('bin/event-disclaim');
    expect(packageJson.files).not.toContain('scripts/disclaim.c');
  });

  it('does not ship stale EventKitCLI paths', () => {
    for (const stale of [
      'bin/EventKitCLI',
      'scripts/build-swift.mjs',
      'src/swift/EventKitCLI.swift',
      'src/swift/Info.plist',
      'src/swift/EventKitCLI.entitlements',
    ]) {
      expect(packageJson.files).not.toContain(stale);
    }
  });

  it('does not ship the full src/ tree (no tests, no compiled output)', () => {
    // Wildcards in `files` would re-add `*.test.ts` and the vendored Swift
    // package to consumers' node_modules for no benefit.
    expect(packageJson.files).not.toContain('src/');
    expect(packageJson.files).not.toContain('src/**');
  });

  it('pins every executable release action to a full commit SHA', () => {
    const actionReferences = [
      ...releaseWorkflow.matchAll(/^\s*(?:-\s*)?uses:\s*["']?([^\s"'#]+)/gm),
    ].map((match) => match[1]);
    expect(actionReferences.length).toBeGreaterThan(0);
    for (const reference of actionReferences) {
      expect(reference).toMatch(/^(\.\/[\w./-]+|[\w./-]+@[a-f0-9]{40})$/);
    }
  });

  it('publishes only what the package checks built and tested', () => {
    expect(releaseWorkflow).toMatch(
      /package:\n {4}uses: \.\/\.github\/workflows\/macos-pr\.yml/,
    );
    const publish = releaseWorkflow.slice(releaseWorkflow.indexOf('publish:'));
    expect(publish).toMatch(/needs: package/);
    expect(publish).not.toMatch(/actions\/checkout|pnpm|npm install/);
    expect(publish).toMatch(/sha256sum -c SHA256SUMS/);
    expect(publish).toMatch(/npm \$\{TAG#v\}/);
    expect(releaseWorkflow.match(/: write\b/g)).toHaveLength(1);
  });

  it('keeps the built helper out of git', () => {
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/^\/bin\/event$/m);
  });
});
