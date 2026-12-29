// Builds bin/event, the Swift helper in helper/, for both Mac processor types.
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const packagePath = path.join(projectRoot, 'helper');
const outputFile = path.join(projectRoot, 'bin', 'event');
const infoPlist = path.join(projectRoot, 'scripts', 'event-Info.plist');
const entitlements = path.join(projectRoot, 'scripts', 'event.entitlements');

// The CFBundleIdentifier in event-Info.plist. A fixed name keeps the macOS
// permission attached to the same program after a rebuild.
const IDENTIFIER = 'io.github.dawidadamski.event';

// Kept equal to `platforms` in helper/Package.swift.
const TRIPLES = ['arm64-apple-macosx14.0', 'x86_64-apple-macosx14.0'];

/** Passes arguments as a list, so a path with spaces or `$` stays intact. */
async function run(command, args) {
  const { stdout } = await execFileAsync(command, args, {
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}

/** Builds one processor type and returns the path of the program. */
async function buildSlice(triple) {
  const options = [
    ...['build', '-c', 'release', '--product', 'event'],
    ...['--package-path', packagePath, '--triple', triple],
    // Separate folders let both builds run at the same time.
    ...['--scratch-path', path.join(packagePath, `.build-${triple}`)],
  ];
  const program = path.join(
    await run('swift', [...options, '--show-bin-path']),
    'event',
  );
  // Swift does not notice a changed Info.plist. A missing program is linked again.
  await fs.rm(program, { force: true });
  const embedInfo = ['-sectcreate', '__TEXT', '__info_plist', infoPlist];
  await run('swift', [
    ...options,
    ...embedInfo.flatMap((argument) => ['-Xlinker', argument]),
  ]);
  return program;
}

/**
 * APPLE_SIGNING_IDENTITY, or the only Developer ID or Apple Development
 * certificate of the user, or `-` for a signature without a certificate.
 */
async function findSigningIdentity() {
  if (process.env.APPLE_SIGNING_IDENTITY) {
    return process.env.APPLE_SIGNING_IDENTITY;
  }
  const list = await run('security', [
    ...['find-identity', '-v', '-p', 'codesigning'],
  ]);
  const names = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  for (const prefix of ['Developer ID Application:', 'Apple Development:']) {
    const matching = names.filter((name) => name.startsWith(prefix));
    if (matching.length === 1) return matching[0];
    if (matching.length > 1) {
      console.warn(
        `Several "${prefix}" certificates found. Set APPLE_SIGNING_IDENTITY to choose one.`,
      );
      break;
    }
  }
  console.warn('Signing ad-hoc, without a certificate.');
  return '-';
}

async function sign(identity) {
  await run('codesign', [
    ...['--force', '--sign', identity, '--identifier', IDENTIFIER],
    // The hardened runtime needs the entitlements to ask for access to data.
    ...['--options', 'runtime', '--entitlements', entitlements],
    ...(identity === '-' ? [] : ['--timestamp']),
    outputFile,
  ]);
}

async function main() {
  if (process.platform !== 'darwin') {
    throw new Error('The helper can only be built on macOS.');
  }
  console.log('Building bin/event...');
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  const slices = await Promise.all(TRIPLES.map(buildSlice));
  await run('xcrun', ['lipo', '-create', '-output', outputFile, ...slices]);
  await fs.chmod(outputFile, 0o755);
  await sign(await findSigningIdentity());
  console.log(`Built ${outputFile}`);
}

main().catch((error) => {
  // Swift prints compiler errors to stdout.
  console.error(error.stdout || '', error.stderr || error.message);
  console.error(
    'Building bin/event failed. It needs the Xcode Command Line Tools with ' +
      'Swift 6.3 or later. Check with `swift --version`, and install or update ' +
      'them with `xcode-select --install`.',
  );
  process.exit(1);
});
