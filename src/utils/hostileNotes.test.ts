import { parseSubtasks } from './subtaskUtils.js';
import { stripTags } from './tagUtils.js';

const checklist = (line: string) =>
  `---SUBTASKS---\n${line}\n---END SUBTASKS---`;

// Another person can write these notes in a shared list. With a slow pattern,
// one such reminder would stop the server for minutes.
it('reads notes with very long runs of spaces quickly', () => {
  const spaces = ' '.repeat(100_000);
  const start = performance.now();
  parseSubtasks(checklist(`[ ] {a1} x${spaces}y`));
  parseSubtasks(checklist(`[ ] {a1}${spaces}x\u2028b`));
  stripTags(`x${spaces}y`);
  expect(performance.now() - start).toBeLessThan(500);
});

it('keeps inner spaces of a title and drops outer ones', () => {
  expect(parseSubtasks(checklist('[x] {a1}   two  words  '))).toEqual([
    { id: 'a1', title: 'two  words', isCompleted: true },
  ]);
  expect(parseSubtasks(checklist('[x] {a1}   '))).toEqual([]);
});
