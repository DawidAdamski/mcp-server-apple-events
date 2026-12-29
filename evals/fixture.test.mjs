import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { handleToolCall } from '../dist/tools/index.js';
import { __setRepositories } from '../dist/utils/repositoryFactory.js';
import { createFixture, dateFrom, TIME_ZONE, today } from './fixture.mjs';

process.env.TZ = TIME_ZONE;
const date = dateFrom(today());
const named = (snapshot, title) =>
  snapshot.reminders.find((r) => r.title === title);

test('the seed has the documented totals', async () => {
  const { repositories, snapshot } = await createFixture();
  const open = await repositories.reminder.findReminders();
  assert.equal(open.length, 300);
  assert.equal(open.filter((r) => r.list === 'Praca').length, 73);
  const overdue = await repositories.reminder.findReminders({
    dueWithin: 'overdue',
  });
  assert.equal(overdue.length, 4);
  const all = await snapshot();
  assert.equal(all.reminders.length, 340);
  assert.ok(all.reminders.every((r) => r.list));
  assert.equal(all.events.length, 30);
});

test('an unfiltered read stays within one page', async () => {
  const { repositories } = await createFixture();
  __setRepositories(repositories);
  try {
    const seen = new Set();
    let cursor;
    do {
      const { structuredContent } = await handleToolCall('reminders_read', {
        limit: 100,
        ...(cursor && { cursor }),
      });
      const { records, page } = structuredContent;
      assert.ok(Buffer.byteLength(JSON.stringify(records)) <= 20_000);
      assert.equal(page.total, 300);
      for (const { id } of records) {
        assert.ok(!seen.has(id));
        seen.add(id);
      }
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(seen.size, 300);
  } finally {
    __setRepositories(undefined);
  }
});

test('dates cross month and daylight-saving boundaries', () => {
  assert.equal(dateFrom('2026-12-31')(1), '2027-01-01');
  assert.equal(dateFrom('2027-03-27')(2), '2027-03-29');
});

test('returned records do not share state with the store', async () => {
  const { snapshot } = await createFixture();
  const first = await snapshot();
  first.reminders[0].title = 'changed';
  assert.notEqual((await snapshot()).reminders[0].title, 'changed');
});

test('reminder alarms can be set, added, replaced and cleared', async () => {
  const { repositories } = await createFixture();
  const { reminder } = repositories;
  const offsets = (record) =>
    (record.alarms ?? []).map((a) => a.relativeOffset);
  const created = await reminder.createReminder({
    title: 'Test',
    dueDate: `${date(1)} 09:00:00`,
    alarms: [0],
  });
  assert.deepEqual(offsets(created), [0]);
  const { id } = created;
  const added = await reminder.updateReminder({ id, addAlarms: [15, 0] });
  assert.deepEqual(offsets(added), [0, -900]);
  const replaced = await reminder.updateReminder({
    id,
    newTitle: 'New',
    alarms: [5],
  });
  assert.equal(replaced.title, 'New');
  assert.deepEqual(offsets(replaced), [-300]);
  await reminder.updateReminder({ id, clearAlarms: true });
  assert.deepEqual(offsets(await reminder.findReminderById(id)), []);
});

test('the server records calls, invitations and snapshots', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'evals-'));
  const file = join(directory, 'result.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  const client = new Client({ name: 'test', version: '1' });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL('./server.mjs', import.meta.url))],
        env: { EVAL_RESULT_FILE: file, TZ: TIME_ZONE },
      }),
    );
    assert.deepEqual(read().calls, []);

    const workshop = read().before.events.find((e) =>
      e.title.startsWith('Warsztat'),
    );
    await client.callTool({
      name: 'calendar_invite',
      arguments: { id: workshop.id, attendees: ['a@example.com'] },
    });
    await client.callTool({
      name: 'reminders_write',
      arguments: {
        action: 'update',
        id: named(read().before, 'Wysłać fakturę').id,
        completed: true,
      },
    });
    await client.callTool({
      name: 'reminders_write',
      arguments: {
        action: 'update',
        id: named(read().before, 'Wysłać fakturę').id,
        targetList: 'Dom',
      },
    });

    const result = read();
    assert.deepEqual(result.invitations, [
      { id: workshop.id, emails: ['a@example.com'] },
    ]);
    assert.equal(named(result.before, 'Wysłać fakturę').isCompleted, false);
    assert.equal(named(result.after, 'Wysłać fakturę').isCompleted, true);
    assert.deepEqual(
      result.calls.map((c) => [c.isError, c.unsupported]),
      [
        [false, false],
        [false, false],
        [true, true],
      ],
    );
    assert.ok(result.calls.every((c) => c.resultChars > 0));
  } finally {
    await client.close();
    rmSync(directory, { recursive: true });
  }
});
