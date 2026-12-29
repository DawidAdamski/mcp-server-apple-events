import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compare,
  compareReport,
  median,
  parseStream,
  report,
  sessionProblem,
} from './run.mjs';

const trials = (task, passes, count = 3) =>
  Array.from({ length: count }, (_, i) => ({
    task,
    n: i + 1,
    pass: i < passes,
    reason: 'secret reason',
    calls: i + 1,
    errors: 0,
    unsupported: 0,
    resultChars: 100 * (i + 1),
    inputTokens: 10,
    outputTokens: 5,
    seconds: 1.5,
    costUsd: 0.01,
  }));
const run = (label, ...groups) => ({
  label,
  model: 'm',
  cliVersion: '1',
  commit: 'abc',
  dirty: false,
  date: '2026-01-01',
  trials: groups.flat(),
});
const suspects = (a, b) =>
  compare(run('a', ...a), run('b', ...b))
    .filter((r) => r.suspect)
    .map((r) => r.task);

test('median handles odd, even and empty input', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([10, 2, 1, 3]), 2.5);
  assert.equal(median([]), 0);
});

test('one lost pass is not suspect, two are', () => {
  assert.deepEqual(suspects([trials('x', 3)], [trials('x', 2)]), []);
  assert.deepEqual(suspects([trials('x', 3)], [trials('x', 1)]), ['x']);
});

test('three single losses make each of them suspect', () => {
  const three = (n) => ['x', 'y', 'z'].map((task) => trials(task, n));
  assert.deepEqual(
    suspects([...three(3), trials('w', 3)], [...three(2), trials('w', 3)]),
    ['x', 'y', 'z'],
  );
});

test('gains offset losses in the total', () => {
  const a = [trials('x', 3), trials('y', 3), trials('z', 3), trials('w', 0)];
  const b = [trials('x', 2), trials('y', 2), trials('z', 2), trials('w', 1)];
  assert.deepEqual(suspects(a, b), []);
});

test('runs with different trial counts cannot be compared', () => {
  assert.throws(
    () => compare(run('a', trials('x', 3)), run('b', trials('x', 3, 10))),
    /trials/,
  );
});

test('the stream parser skips broken lines', () => {
  const text = [
    '{"type":"system","subtype":"init","tools":[]}',
    'not json',
    '{"type":"result","result":"ok"}',
    '',
  ].join('\n');
  const { init, result } = parseStream(text);
  assert.deepEqual(init.tools, []);
  assert.equal(result.result, 'ok');
});

test('a session must have only the apple server tools', () => {
  const init = (status, tools) => ({
    mcp_servers: [{ name: 'apple', status }],
    tools,
  });
  assert.equal(
    sessionProblem(init('connected', ['mcp__apple__reminders_tasks'])),
    undefined,
  );
  assert.match(sessionProblem(init('connected', ['Bash'])), /Bash/);
  assert.match(sessionProblem(init('failed', [])), /failed/);
  assert.match(sessionProblem(undefined), /init/);
});

test('reports show medians, and only passes for held-out tasks', () => {
  const text = report(run('a', trials('overdue', 2), trials('injection', 1)));
  assert.match(text, /\| overdue \| 2\/3 \| 2 \| 0 \| 0 \| 200 /);
  assert.match(text, /\| injection \| 1\/3 \|\s+\|/);
  assert.match(text, /Total \| 3\/6/);
  assert.doesNotMatch(text, /secret reason/);
  assert.match(
    compareReport(run('a', trials('x', 3)), run('b', trials('x', 0))),
    /\| x \| 3 → 0 \| yes \|/,
  );
});
