import { readFileSync } from 'node:fs';

const read = (file: string): string => readFileSync(file, 'utf8');

const buildScript = read('scripts/build-event.mjs');
const infoPlist = read('scripts/event-Info.plist');
const entitlements = read('scripts/event.entitlements');

// scripts/check-event.sh checks the built program itself.
describe('scripts/build-event.mjs', () => {
  it('builds the helper for Apple silicon only, as package.json says', () => {
    expect(buildScript).toMatch(/projectRoot, 'helper'/);
    expect(buildScript).toMatch(/'build', '-c', 'release'/);
    expect(buildScript).toMatch(/arm64-apple-macosx14\.0/);
    const { os, cpu } = JSON.parse(read('package.json'));
    expect({ os, cpu }).toEqual({ os: ['darwin'], cpu: ['arm64'] });
  });

  it('targets the same macOS version as the Swift package', () => {
    expect(read('helper/Package.swift')).toMatch(/\.macOS\(\.v14\)/);
  });

  it('embeds Info.plist and signs with the hardened runtime and entitlements', () => {
    expect(buildScript).toMatch(/'-sectcreate', '__TEXT', '__info_plist'/);
    expect(buildScript).toMatch(/'--options', 'runtime', '--entitlements'/);
  });

  it('signs under the identifier in Info.plist', () => {
    const identifier = infoPlist.match(
      /CFBundleIdentifier<\/key>\s*<string>([^<]+)/,
    )?.[1];
    expect(identifier).toBeTruthy();
    expect(buildScript).toContain(`IDENTIFIER = '${identifier}'`);
  });

  it('does not build a responsibility-disclaim helper', () => {
    expect(buildScript).not.toMatch(/disclaim/i);
  });
});

describe('the Swift helper', () => {
  it('has no third-party dependencies', () => {
    expect(read('helper/Package.swift')).not.toMatch(/\.package\(/);
  });

  it('explains every kind of access that it asks for', () => {
    for (const domain of ['Reminders', 'Calendars']) {
      for (const scope of ['', 'FullAccess', 'WriteOnlyAccess']) {
        expect(infoPlist).toContain(
          `<key>NS${domain}${scope}UsageDescription</key>`,
        );
      }
    }
    expect(infoPlist).toMatch(
      /NSAppleEventsUsageDescription<\/key>\s*<string>[^<]+/,
    );
  });

  it('holds only the entitlements that it needs', () => {
    const keys = [...entitlements.matchAll(/<key>([^<]+)/g)].map((m) => m[1]);
    expect(keys.sort()).toEqual([
      'com.apple.security.automation.apple-events',
      'com.apple.security.personal-information.calendars',
      'com.apple.security.personal-information.reminders',
    ]);
  });
});
