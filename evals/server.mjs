/**
 * Stdio MCP server for one evaluation trial. It serves the fixture and writes
 * what happened to EVAL_RESULT_FILE.
 */
import { renameSync, writeFileSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from '../dist/server/server.js';
import { __setRepositories } from '../dist/utils/repositoryFactory.js';
import { createFixture } from './fixture.mjs';

const file = process.env.EVAL_RESULT_FILE;
if (!file) throw new Error('EVAL_RESULT_FILE is required.');
delete process.env.EVENT_BACKEND_MODE;

const { repositories, invitations, snapshot } = await createFixture();
__setRepositories(repositories);

const before = await snapshot();
const calls = [];
const pending = new Map();

async function save() {
  const after = await snapshot();
  const temporary = `${file}.tmp`;
  writeFileSync(
    temporary,
    JSON.stringify({ before, after, invitations, calls }),
  );
  renameSync(temporary, file);
}

const transport = new StdioServerTransport();
transport.onmessage = (message) => {
  if (message.method === 'tools/call') pending.set(message.id, message.params);
};
const send = transport.send.bind(transport);
transport.send = async (message, options) => {
  const params = pending.get(message.id);
  if (params && ('result' in message || 'error' in message)) {
    pending.delete(message.id);
    const text = JSON.stringify(message.result ?? message.error);
    calls.push({
      name: params.name,
      arguments: params.arguments,
      isError: 'error' in message || message.result.isError === true,
      unsupported: text.includes('unavailable in network mode'),
      resultChars: text.length,
    });
    // Save before answering: the client may stop the server right after.
    await save();
  }
  return send(message, options);
};

await save();
const server = createServer({
  name: 'apple-events-mcp',
  version: 'eval',
  // Nobody can answer a question during a trial.
  confirm: 'off',
});
await server.connect(transport);
