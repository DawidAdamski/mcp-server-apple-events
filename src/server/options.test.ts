import { CONFIRM_POLICIES } from '../types/index.js';
import { CLI_HELP, parseServerOptions } from './options.js';

describe('server startup options', () => {
  it('asks before destructive changes by default', () => {
    expect(parseServerOptions([])).toEqual({
      confirm: 'destructive',
      help: false,
    });
  });

  it.each(CONFIRM_POLICIES)('accepts --confirm %s', (policy) => {
    expect(parseServerOptions(['--confirm', policy]).confirm).toBe(policy);
    expect(parseServerOptions([`--confirm=${policy}`]).confirm).toBe(policy);
    expect(CLI_HELP).toContain(`\n  ${policy} `);
  });

  it.each([
    [['--confirm', 'none']],
    [['--confirm=']],
    [['--confirm', 'OFF']],
  ])('names the allowed values for %j', (args) => {
    expect(() => parseServerOptions(args)).toThrow(
      '--confirm must be one of: invite, destructive, all, off.',
    );
  });

  it.each([
    '--require-write-confirmation',
    '--require-write-confirmation=false',
    '--no-require-write-confirmation',
  ])('names the replacement for %s', (arg) => {
    expect(() => parseServerOptions([arg])).toThrow('Use --confirm all');
  });

  it.each([
    '--confirm',
    '--no-confirm',
    '--unknown',
    'false',
    '--help=false',
  ])('rejects invalid option %s', (arg) => {
    expect(() => parseServerOptions([arg])).toThrow();
  });

  it.each(['--help', '-h'])('supports %s', (arg) => {
    expect(parseServerOptions([arg]).help).toBe(true);
    expect(CLI_HELP).toContain('default: destructive');
  });
});
