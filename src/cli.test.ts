import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';

describe('built CLI', () => {
  it.each([
    '--help',
    '-h',
  ])('prints %s and exits without a transport or warning', (arg) => {
    const result = spawnSync(process.execPath, ['dist/index.js', arg], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('default: destructive');
    expect(result.stderr).toBe('');
  });

  it.each([
    { args: ['--require-write-confirmation'] },
    { args: ['--confirm', 'none'] },
    { args: ['--unknown'] },
    { args: ['--no-help'] },
  ])('rejects $args on stderr without starting MCP', ({ args }) => {
    const result = spawnSync(process.execPath, ['dist/index.js', ...args], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Invalid server options:');
  });

  it.each([
    'off',
    'all',
  ])('passes --confirm %s to the running server', async (policy) => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['dist/index.js', '--confirm', policy],
      stderr: 'pipe',
    });
    // Without form support the server would open a real dialog.
    const client = new Client(
      { name: 'cli-test', version: '1' },
      { capabilities: { elicitation: { form: {} } } },
    );
    client.setRequestHandler(ElicitRequestSchema, async () => ({
      action: 'decline',
    }));
    const required = policy === 'all';
    let diagnostic = '';
    transport.stderr?.on('data', (data: Buffer) => {
      diagnostic += data.toString();
    });
    try {
      await client.connect(transport);
      expect(client.getInstructions()).toContain(
        required
          ? 'asks the user to approve every change'
          : 'does not ask the user to approve',
      );
      // Neither call reaches an account: the first is declined and has no
      // lookup before the question, and the second lacks a title. Without the
      // question, the first would still fail, because its list does not exist.
      const result = await client.callTool(
        required
          ? {
              name: 'reminders_write',
              arguments: {
                action: 'create',
                title: 'cli-test',
                list: 'no-such-list',
              },
            }
          : { name: 'reminders_write', arguments: { action: 'create' } },
      );
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain(
        required ? 'did not approve' : 'title',
      );
      expect(diagnostic.includes('--confirm off')).toBe(!required);
    } finally {
      await client.close();
    }
  });
});
