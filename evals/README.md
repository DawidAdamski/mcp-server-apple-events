# Agent evaluations

These evaluations let a real model use the server on made-up data and check what
it did. They never read or write your Calendar or Reminders. The design is in
[docs/designs/01-agent-evaluations.md](../docs/designs/01-agent-evaluations.md).

## Run

You need the `claude` command, signed in. A full run starts it 43 times: 14 tasks
three times, and one check at the start. It uses your Claude plan or credits.

```bash
pnpm run test:evals                      # tests of the evaluations, no model
pnpm run eval --label my-change          # full run
pnpm run eval --label quick --task overdue --trials 1
node evals/run.mjs --compare evals/baseline.json evals/results/my-change.json
```

A label can be used once. Results go to `evals/results/`, which Git ignores.

## Read a report

- **Passes** counts correct outcomes. The other columns are medians per trial.
- **unsupported** counts errors that come from the test data store and not from
  the server, such as moving a reminder to another list. `memory.mjs` holds the
  store.
- **resultChars** is the size of all tool results in one trial.
- For four held-out tasks the report shows only passes. Do not open
  `held-out/` transcripts while you work on the tools. Otherwise you would fit
  the tools to these tasks.

A comparison marks tasks as suspect. That is not yet a regression, because model
output varies. Run each suspect task with `--trials 10` on both versions. The
regression is confirmed if the new version passes at least three times fewer.

## Baseline

`baseline.json` was measured on the 1.x tool surface. Every trial passed (42 of
42). These tasks can therefore show a loss or a change in size, but not a gain
in accuracy.
