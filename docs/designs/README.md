# Designs for apple-events-mcp 2.0

These designs align the server with Anthropic's guidance on writing tools for
agents and with the MCP tools specification. Each document has a feature
specification and an implementation plan.

## Sources

- [Writing effective tools for AI agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [MCP specification: tools](https://modelcontextprotocol.io/specification/latest/server/tools)

## Order

Implement in this order. Each design assumes that the earlier rows are merged.
Write confirmation comes early because the tool split alone enforces nothing.

| Step | Design | Depends on |
| --- | --- | --- |
| 1 | [1: Agent evaluations](01-agent-evaluations.md) | none |
| 2 | [2: Tool split and annotations](02-tool-split-and-annotations.md) | 1 |
| 3 | [8: Write confirmation](08-write-confirmation.md) | 2 |
| 4 | [3: Strict input schemas](03-strict-input-schemas.md) | 2 |
| 5 | [4: Bounded responses](04-bounded-responses.md) | 2, 3 |
| 6 | [5: Output contract and field names](05-output-contract.md) | 2, 3, 4 |
| 7 | [6: Tool descriptions](06-tool-descriptions.md) | 2 to 5 |
| 8 | [7: Actionable errors](07-actionable-errors.md) | 2, 3, 5 |

## Decisions that apply to every design

- The fork breaks compatibility with the 1.x tool names and field names. There
  are no aliases for old names.
- Both backends (`cli` and `network`) keep working. Network mode gets no new
  features. A tool that network mode cannot serve returns the existing
  `NotSupportedInThisModeError`.
- No new runtime dependencies. `zod/v3` stays; moving to zod 4 is out of scope.
- Results are compared with the rule in design 1, called "no confirmed
  regression".
- Tests never touch real Calendar or Reminders data.
- Every phase ends with `pnpm exec biome check`, `pnpm exec tsc --noEmit`,
  `pnpm run build:ts` and Jest passing. Jest excludes `src/e2e.test.ts` and
  `*.integration.test.ts` and `*.corpus.test.ts`, as CI does.
