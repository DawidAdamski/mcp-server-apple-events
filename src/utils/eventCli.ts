/**
 * @fileoverview `event` CLI execution wrapper
 * @module utils/eventCli
 * @description Spawns the Swift helper `bin/event`, built from helper/, and
 * translates its stdout / stderr / exit code into JSON results, plain-text
 * results, or domain-specific errors. `event` outputs raw JSON to stdout and
 * writes `Error: <message>` to stderr with a non-zero exit code on failure.
 */

import type { ExecFileException } from 'node:child_process';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  findSecureBinaryPath,
  getEnvironmentBinaryConfig,
} from './binaryValidator.js';
import { FILE_SYSTEM } from './constants.js';
import {
  CliInternalError,
  CliPermissionError,
  CliUserError,
  outcomeText,
  type PermissionDomain,
} from './errorHandling.js';
import { bufferToString } from './helpers.js';
import { findProjectRoot } from './projectUtils.js';

/**
 * Validated binary path plus a fingerprint of the file at validation time.
 * Re-validate when the on-disk binary changes (closes the TOCTOU window
 * between calls); short-circuit otherwise.
 */
interface BinaryFingerprint {
  ino: number;
  mtimeMs: number;
  size: number;
}

interface ResolvedLaunch {
  cliPath: string;
}

let cachedLaunch: {
  launch: ResolvedLaunch;
  cliFingerprint: BinaryFingerprint;
} | null = null;

/** Clears the cached binary path (for testing). */
export function clearEventBinaryPathCache(): void {
  cachedLaunch = null;
  warnedInvalidTimeout = false;
}

const fingerprintFor = (filePath: string): BinaryFingerprint | null => {
  try {
    const stat = fs.statSync(filePath);
    return { ino: stat.ino, mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
};

const fingerprintMatches = (
  a: BinaryFingerprint | null,
  b: BinaryFingerprint | null,
): boolean =>
  a !== null &&
  b !== null &&
  a.ino === b.ino &&
  a.mtimeMs === b.mtimeMs &&
  a.size === b.size;

/**
 * Maximum wall-clock time the `event` CLI may run before the child is killed
 * (default 30 s, overridable via `EVENTKIT_CLI_TIMEOUT_MS`). `execFile`'s
 * default timeout is 0 — "wait forever" — which hangs the MCP request and
 * leaks a child when `event` blocks on an EventKit permission prompt that can
 * never be displayed (headless/launchd context, issue #113). SIGKILL ensures
 * the direct child cannot ignore the timeout.
 */
const DEFAULT_CLI_TIMEOUT_MS = 30_000;

/**
 * Ceiling on a single `event` invocation's stdout.
 *
 * Some reads still transfer a whole collection: `findReminders` lists every
 * reminder, and `findEvents` lists every event in the caller's window. On a
 * busy account that JSON is already past 10 MB, which silently turned the
 * call into a generic failure. Sized well above the observed worst case
 * rather than trimmed to it, because overflowing costs a whole spawn and the
 * buffer is transient.
 */
const MAX_CLI_STDOUT_BYTES = 64 * 1024 * 1024;

// Node's internal timer clamps at 2^31 - 1 ms (emitting a
// TimeoutOverflowWarning and killing ~immediately); clamp here so absurd
// values mean "effectively no timeout" instead of an instant SIGKILL.
const MAX_CLI_TIMEOUT_MS = 2_147_483_647;

// Emitted once per process so a silently-ignored (invalid/zero) timeout
// config is diagnosable from the host's MCP server logs.
let warnedInvalidTimeout = false;

function warnInvalidTimeout(raw: string): void {
  if (!warnedInvalidTimeout && process.env.NODE_ENV !== 'test') {
    warnedInvalidTimeout = true;
    console.error(
      `Invalid EVENTKIT_CLI_TIMEOUT_MS value "${raw}" — expected a positive integer ` +
        `number of milliseconds (e.g. 30000 or 120_000); falling back to ` +
        `${DEFAULT_CLI_TIMEOUT_MS}. Zero cannot disable the timeout.`,
    );
  }
}

function resolveCliTimeoutMs(): number {
  const raw = process.env.EVENTKIT_CLI_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_CLI_TIMEOUT_MS;
  // Accept numeric-separator syntax ("120_000", matching this file's own
  // `30_000` literals) but nothing else: exponent/hex forms ("1e3", "0x10")
  // would silently change meaning, commas are locale-dependent.
  const digits = raw.trim().replace(/_/g, '');
  if (!/^\d+$/.test(digits)) {
    warnInvalidTimeout(raw);
    return DEFAULT_CLI_TIMEOUT_MS;
  }
  const parsed = Number(digits);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    warnInvalidTimeout(raw);
    return DEFAULT_CLI_TIMEOUT_MS;
  }
  return Math.min(parsed, MAX_CLI_TIMEOUT_MS);
}

interface ExecResult {
  stdout: string | Buffer;
  stderr: string | Buffer;
  /** The enforced timeout for this spawn (captured once at spawn time). */
  timeoutMs: number;
}

const execFilePromise = (
  cliPath: string,
  args: string[],
): Promise<{ result: ExecResult; error: ExecFileException | null }> =>
  new Promise((resolve) => {
    const timeoutMs = resolveCliTimeoutMs();
    execFile(
      cliPath,
      args,
      {
        maxBuffer: MAX_CLI_STDOUT_BYTES,
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
      },
      (error, stdout, stderr) => {
        // Hand both branches to the caller so it can decide based on stderr
        // content rather than the exit code alone — `event` writes readable
        // messages on stderr for every exit code: 1 for a failed command, 64 for
        // a wrong command line.
        resolve({
          result: { stdout, stderr, timeoutMs },
          error: error ?? null,
        });
      },
    );
  });

export { CliPermissionError, type PermissionDomain };

/**
 * Detects an `event` permission error and which EventKit domain it belongs to.
 *
 * `event`'s error format is `Error: Permission denied: <domain-specific text>`
 * where the domain word ("Reminders" / "Reminder" or "Calendar"/"Calendars")
 * always appears in the second half of the message. We match anchored on the
 * "Permission denied" prefix so we never misclassify the unrelated phrase
 * "permission" used in normal output.
 */
// An ordered array (not a `Record`) because iteration order matters: a
// defensive message that names both domains is attributed to whichever
// pattern appears first here, and `Record`/`Object.entries` iteration order
// isn't guaranteed by the type system even though it happens to match
// insertion order at runtime.
const PERMISSION_DOMAIN_PATTERNS: [PermissionDomain, RegExp][] = [
  ['reminders', /Permission denied:[\s\S]*?reminders?/i],
  ['calendars', /Permission denied:[\s\S]*?calendars?/i],
];

function detectPermissionDomain(message: string): PermissionDomain | null {
  for (const [domain, pattern] of PERMISSION_DOMAIN_PATTERNS) {
    if (pattern.test(message)) {
      return domain;
    }
  }
  return null;
}

const CHANGING_WORDS = ['create', 'update', 'delete'];

/** True for `reminders update --id=…`, false for reads and `--help`. */
function isChangingCommand(args: string[]): boolean {
  const firstOption = args.findIndex((arg) => arg.startsWith('-'));
  const words = firstOption === -1 ? args : args.slice(0, firstOption);
  return (
    args[words.length] !== '--help' &&
    words.some((word) => CHANGING_WORDS.includes(word))
  );
}

const unusableAnswer = (args: string[], detail: string): CliInternalError =>
  new CliInternalError(
    `the helper did not return a usable answer. ${outcomeText(isChangingCommand(args))}`,
    detail,
  );

const couldNotStart = (error: unknown): CliInternalError =>
  new CliInternalError(
    `the helper could not start. Tell the user to rebuild bin/event. ${outcomeText(false)}`,
    String(error),
  );

const STRUCTURED_PREFIX = 'Error: ';

/** Tells the model how to go on. The helper looks items up before any change. */
const NOT_FOUND_HINTS: [string, string][] = [
  ['Not found: Reminder ', 'Call reminders_read for current ids.'],
  ['Not found: List ', 'Call reminders_lists_read for exact names.'],
  ['Not found: Event ', 'Call calendar_read with dates for current ids.'],
  ['Not found: Calendar ', 'Call calendar_calendars_read for exact names.'],
];

/** Only for text that `event` wrote for the user, after `Error: `. */
export function helperError(message: string): Error {
  const domain = detectPermissionDomain(message);
  if (domain) {
    const hint =
      domain === 'calendars' && /calendar access was denied/i.test(message)
        ? ' If there was no prompt, check the responsible process in macOS Console (AUTHREQ_ATTRIBUTION). A hardened Node runtime may lack the Calendars entitlement. Use a host and runtime that support Full Calendar Access.'
        : '';
    return new CliPermissionError(message + hint, domain);
  }
  const hint = NOT_FOUND_HINTS.find(([prefix]) => message.startsWith(prefix));
  return new CliUserError(
    hint ? `${message}. ${hint[1]} ${outcomeText(false)}` : message,
  );
}

async function runEventCli(
  launch: ResolvedLaunch,
  args: string[],
): Promise<ExecResult> {
  // Preserve macOS responsibility attribution to the calling application.
  const { result, error } = await execFilePromise(launch.cliPath, args).catch(
    (thrown: unknown) => {
      throw couldNotStart(thrown);
    },
  );
  if (!error) return result;

  const outcome = outcomeText(isChangingCommand(args));
  // Node also kills the child to enforce `maxBuffer`, so this check comes
  // before the timeout: the two need opposite fixes.
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    throw new CliUserError(
      `event execution failed: output exceeded the ${MAX_CLI_STDOUT_BYTES}-byte ` +
        'read buffer. Reads spanning many years of a large account can outgrow it; ' +
        `narrow the date range, or raise MAX_CLI_STDOUT_BYTES in eventCli.ts. ${outcome}`,
    );
  }
  // `killed` is true only when *we* killed the child: a death by an external
  // signal leaves it false.
  if (error.killed) {
    throw new CliUserError(
      `event execution failed: timed out after ${result.timeoutMs} ms (killed). ` +
        'The CLI was stuck — possible causes: an EventKit permission prompt that cannot ' +
        'be displayed (headless/launchd context), a slow operation exceeding the timeout, ' +
        'or a stalled system. Grant access in System Settings > Privacy & Security if a ' +
        `prompt was expected; otherwise raise EVENTKIT_CLI_TIMEOUT_MS. ${outcome}`,
    );
  }
  // An exit code is a number. A string, such as ENOENT, means no process ran.
  if (typeof error.code === 'string') throw couldNotStart(error);

  const stderr = (bufferToString(result.stderr) ?? '')
    .replace(/\r?\n/g, '\n')
    .trim();
  if (stderr.startsWith(STRUCTURED_PREFIX)) {
    throw helperError(stderr.slice(STRUCTURED_PREFIX.length));
  }
  throw unusableAnswer(args, stderr || String(error));
}

function resolveLaunchOrThrow(): ResolvedLaunch {
  if (cachedLaunch) {
    const { launch } = cachedLaunch;
    const cliOk = fingerprintMatches(
      cachedLaunch.cliFingerprint,
      fingerprintFor(launch.cliPath),
    );
    if (cliOk) {
      return launch;
    }
  }
  cachedLaunch = null;

  const projectRoot = findProjectRoot();
  const binaryName = FILE_SYSTEM.SWIFT_BINARY_NAME;
  const canonicalPath = path.join(projectRoot, 'bin', binaryName);

  // Restrict the validator's suffix matcher to this one absolute path so a
  // misconfigured allowlist can't accept `/usr/local/bin/event` or any other
  // `bin/event` on disk by accident.
  const config = {
    ...getEnvironmentBinaryConfig(),
    allowedPaths: [canonicalPath],
  };

  const { path: cliPath } = findSecureBinaryPath([canonicalPath], config);
  if (!cliPath) {
    throw new CliUserError(
      `event CLI binary not found at ${canonicalPath}.

The Swift helper is normally built automatically by the
postinstall script, but that step may have been skipped or failed (for example
when the package was installed without devDependencies, on a non-macOS host,
or before Xcode Command Line Tools were available).

To build it manually, clone the repository and run a local build:
   git clone https://github.com/DawidAdamski/mcp-server-apple-events.git
   cd mcp-server-apple-events
   pnpm install
   pnpm build

Then use the local path in your Claude Desktop config:
   "command": "node",
   "args": ["/absolute/path/to/mcp-server-apple-events/dist/index.js"]`,
    );
  }

  const launch: ResolvedLaunch = { cliPath };
  const cliFingerprint = fingerprintFor(cliPath);
  if (cliFingerprint) {
    cachedLaunch = { launch, cliFingerprint };
  }
  return launch;
}

function parseCliJson<T>(stdout: string, args: string[]): T {
  try {
    return JSON.parse(stdout) as T;
  } catch (error) {
    throw unusableAnswer(args, `Invalid CLI output - ${String(error)}`);
  }
}

/**
 * Executes the `event` binary and parses its stdout as raw JSON.
 *
 * @template T - Expected JSON type emitted by `event`
 * @param args - Full argv (including subcommand and `--json` where supported)
 * @returns Parsed JSON value
 * @throws {CliPermissionError} on EventKit permission failure (domain-typed)
 * @throws {CliUserError} on application errors surfaced by `event` (Not found,
 *   Invalid input, usage errors)
 * @throws {CliInternalError} when the binary cannot start, or when it crashes
 *   or prints nothing readable
 *
 * @security
 * - Uses `execFile` (not `exec`) so shell metacharacters in argv are inert.
 * - Argv is passed as an array; each token is delivered to the binary verbatim
 *   via `execve()`, preventing argument-boundary injection.
 * - Binary path is validated against an allowlist tied to the project root.
 */
export async function executeEventCliJson<T>(args: string[]): Promise<T> {
  const launch = resolveLaunchOrThrow();
  const { stdout } = await runEventCli(launch, args);
  return parseCliJson<T>(bufferToString(stdout) ?? '', args);
}

/**
 * Executes the `event` binary and returns its trimmed stdout as plain text.
 * Used for commands that emit a success message instead of JSON (e.g.
 * `event reminders delete` returns "Reminder deleted successfully").
 */
export async function executeEventCliPlain(args: string[]): Promise<string> {
  const launch = resolveLaunchOrThrow();
  const { stdout } = await runEventCli(launch, args);
  const normalized = bufferToString(stdout) ?? '';
  return normalized.trim();
}
