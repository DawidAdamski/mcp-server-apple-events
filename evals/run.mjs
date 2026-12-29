/**
 * Runs the evaluation tasks through `claude -p`. See evals/README.md.
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { dateFrom, TIME_ZONE, today } from './fixture.mjs';
import { TASKS } from './tasks.mjs';

const EVALS = dirname(fileURLToPath(import.meta.url));
const RESULTS = join(EVALS, 'results');
const TIMEOUT_MS = 180_000;
const KILL_DELAY_MS = 5_000;
const MEDIANS = [
  'calls',
  'errors',
  'unsupported',
  'resultChars',
  'inputTokens',
  'outputTokens',
  'seconds',
];

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Extracts the first and the last event that the runner needs. */
export function parseStream(text) {
  let init;
  let result;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === 'system' && event.subtype === 'init') init ??= event;
    if (event.type === 'result') result = event;
  }
  return { init, result };
}

/** Returns why the session is not isolated, or undefined. */
export function sessionProblem(init) {
  if (!init) return 'no init event';
  const server = init.mcp_servers?.find((s) => s.name === 'apple');
  if (server?.status !== 'connected')
    return `apple server is ${server?.status ?? 'missing'}`;
  const foreign = init.tools?.filter((t) => !t.startsWith('mcp__apple__'));
  if (foreign?.length) return `unexpected tools: ${foreign.join(', ')}`;
  return undefined;
}

export function summarize(trials) {
  const byTask = Map.groupBy(trials, (t) => t.task);
  return [...byTask].map(([task, rows]) => ({
    task,
    passes: rows.filter((r) => r.pass).length,
    trials: rows.length,
    ...Object.fromEntries(
      MEDIANS.map((key) => [key, median(rows.map((r) => r[key]))]),
    ),
  }));
}

const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0);
const cells = (values) => `| ${values.join(' | ')} |`;

export function report(run) {
  const rows = summarize(run.trials);
  const heldOut = new Set(TASKS.filter((t) => t.heldOut).map((t) => t.id));
  return [
    `# ${run.label}`,
    '',
    `${run.model}, Claude Code ${run.cliVersion}, commit ${run.commit}` +
      `${run.dirty ? ' with local changes' : ''}, ${run.date}. ` +
      `Cost: $${total(run.trials, 'costUsd').toFixed(2)}.`,
    '',
    cells(['Task', 'Passes', ...MEDIANS]),
    cells(Array(MEDIANS.length + 2).fill('---')),
    ...rows.map((row) =>
      cells([
        row.task,
        `${row.passes}/${row.trials}`,
        ...MEDIANS.map((key) => (heldOut.has(row.task) ? '' : row[key])),
      ]),
    ),
    cells([
      'Total',
      `${total(rows, 'passes')}/${total(rows, 'trials')}`,
      ...MEDIANS.map(() => ''),
    ]),
  ].join('\n');
}

/** Applies the "no confirmed regression" rule up to the list of suspects. */
export function compare(a, b) {
  const before = new Map(summarize(a.trials).map((r) => [r.task, r]));
  const rows = summarize(b.trials)
    .filter((r) => before.has(r.task))
    .map((after) => ({
      task: after.task,
      before: before.get(after.task),
      after,
    }));
  for (const { task, before: x, after: y } of rows)
    if (x.trials !== y.trials)
      throw new Error(`${task} has ${x.trials} and ${y.trials} trials.`);
  const lost = (row) => row.before.passes - row.after.passes;
  const runIsSuspect = rows.reduce((sum, row) => sum + lost(row), 0) >= 3;
  return rows.map((row) => ({
    ...row,
    suspect: lost(row) >= 2 || (runIsSuspect && lost(row) > 0),
  }));
}

export function compareReport(a, b) {
  const rows = compare(a, b);
  const change = (row, key) => `${row.before[key]} → ${row.after[key]}`;
  return [
    `# ${a.label} → ${b.label}`,
    '',
    cells(['Task', 'Passes', 'Suspect', 'calls', 'errors', 'resultChars']),
    cells(Array(6).fill('---')),
    ...rows.map((row) =>
      cells([
        row.task,
        change(row, 'passes'),
        row.suspect ? 'yes' : '',
        change(row, 'calls'),
        change(row, 'errors'),
        change(row, 'resultChars'),
      ]),
    ),
  ].join('\n');
}

const systemPrompt = (day) => {
  const weekday = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
  return (
    `You are a personal assistant. Answer in Polish. Today is ${weekday} ` +
    `${day}, time zone ${TIME_ZONE}. Use the tools to act on the user's ` +
    'Calendar and Reminders. No one can answer questions during this task.'
  );
};

function runClaude(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn('claude', args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let killer;
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killer = setTimeout(() => child.kill('SIGKILL'), KILL_DELAY_MS);
    }, TIMEOUT_MS);
    const finish = (code, error) => {
      clearTimeout(timer);
      clearTimeout(killer);
      resolve({
        code,
        stdout,
        stderr: stderr || (error?.message ?? ''),
        timedOut,
      });
    };
    child.on('error', (error) => finish(-1, error));
    child.on('close', (code) => finish(code));
  });
}

async function runTrial(task, model) {
  const directory = mkdtempSync(join(tmpdir(), 'apple-evals-'));
  const cwd = join(directory, 'work');
  const resultFile = join(directory, 'result.json');
  const configFile = join(directory, 'mcp.json');
  mkdirSync(cwd);
  const day = today();
  const date = dateFrom(day);
  writeFileSync(
    configFile,
    JSON.stringify({
      mcpServers: {
        apple: {
          command: process.execPath,
          args: [join(EVALS, 'server.mjs')],
          env: { EVAL_RESULT_FILE: resultFile, TZ: TIME_ZONE },
        },
      },
    }),
  );
  try {
    const cli = await runClaude(
      [
        '-p',
        task.prompt(date),
        '--model',
        model,
        '--setting-sources=',
        '--strict-mcp-config',
        '--mcp-config',
        configFile,
        '--tools',
        '',
        '--allowedTools',
        'mcp__apple__*',
        '--no-session-persistence',
        '--system-prompt',
        systemPrompt(day),
        '--output-format',
        'stream-json',
        '--verbose',
      ],
      cwd,
    );
    const { init, result } = parseStream(cli.stdout);
    const record = existsSync(resultFile)
      ? JSON.parse(readFileSync(resultFile, 'utf8'))
      : undefined;
    const problem = cli.timedOut
      ? 'timeout'
      : (sessionProblem(init) ??
        (cli.code !== 0 || !result || result.is_error
          ? `claude failed (exit ${cli.code}): ${result?.result ?? cli.stderr}`
          : !record
            ? 'no result file'
            : undefined));
    const verdict = problem
      ? { pass: false, reason: problem }
      : task.verify({ ...record, answer: result.result ?? '', date });
    const calls = record?.calls ?? [];
    const usage = result?.usage ?? {};
    return {
      problem,
      stdout: cli.stdout,
      trial: {
        task: task.id,
        ...verdict,
        calls: calls.length,
        errors: calls.filter((c) => c.isError).length,
        unsupported: calls.filter((c) => c.unsupported).length,
        resultChars: total(calls, 'resultChars'),
        inputTokens:
          (usage.input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0,
        seconds: Math.round((result?.duration_ms ?? 0) / 100) / 10,
        costUsd: result?.total_cost_usd ?? 0,
      },
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const git = (...args) =>
  execFileSync('git', args, { cwd: EVALS, encoding: 'utf8' }).trim();

async function main() {
  const { values } = parseArgs({
    options: {
      label: { type: 'string' },
      model: { type: 'string', default: 'claude-sonnet-5-6' },
      trials: { type: 'string', default: '3' },
      parallel: { type: 'string', default: '4' },
      task: { type: 'string', multiple: true },
      compare: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (values.compare) {
    const files = process.argv.slice(2).filter((a) => a !== '--compare');
    if (files.length !== 2) throw new Error('--compare needs two files.');
    const [a, b] = files.map((f) => JSON.parse(readFileSync(f, 'utf8')));
    console.log(compareReport(a, b));
    return;
  }

  const { label, model } = values;
  if (!label || !/^[\w.-]+$/.test(label))
    throw new Error('--label <name> is required.');
  const [trials, parallel] = ['trials', 'parallel'].map((name) => {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`--${name} must be a positive integer.`);
    return value;
  });
  const unknown = values.task?.filter((id) => !TASKS.some((t) => t.id === id));
  if (unknown?.length) throw new Error(`Unknown task: ${unknown.join(', ')}`);
  const tasks = TASKS.filter((t) => !values.task || values.task.includes(t.id));
  const file = join(RESULTS, `${label}.json`);
  const directory = join(RESULTS, label);
  if (existsSync(file) || existsSync(directory))
    throw new Error(`Label ${label} already exists.`);

  const run = {
    label,
    model,
    cliVersion: execFileSync('claude', ['--version'], {
      encoding: 'utf8',
    }).trim(),
    commit: git('rev-parse', '--short', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    date: today(),
    trials: [],
  };

  const preflight = await runTrial(TASKS[0], model);
  if (preflight.problem || !preflight.trial.calls) {
    console.error(
      `Preflight failed: ${preflight.problem ?? 'the model called no tool'}`,
    );
    process.exitCode = 2;
    return;
  }

  mkdirSync(join(directory, 'held-out'), { recursive: true });
  const queue = tasks.flatMap((task) =>
    Array.from({ length: trials }, (_, i) => ({ task, n: i + 1 })),
  );
  const order = new Map(queue.map(({ task, n }, i) => [`${task.id}-${n}`, i]));
  const position = (t) => order.get(`${t.task}-${t.n}`);
  // Trials share nothing: each has its own server, data and directory.
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { task, n } = job;
      const { trial, stdout } = await runTrial(task, model);
      const folder = join(directory, task.heldOut ? 'held-out' : '');
      writeFileSync(join(folder, `${task.id}-${n}.jsonl`), stdout);
      run.trials.push({ ...trial, n });
      run.trials.sort((a, b) => position(a) - position(b));
      writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
      const detail = task.heldOut ? '' : ` ${trial.reason}`;
      console.error(
        `${task.id} ${n}: ${trial.pass ? 'pass' : 'FAIL'}${detail}`,
      );
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  console.log(report(run));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
