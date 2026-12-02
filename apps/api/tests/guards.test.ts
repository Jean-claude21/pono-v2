import { describe, expect, it } from 'vitest';
import {
  addedLines,
  declaredDestructions,
  dependenciesGuard,
  lockedPackages,
  migrationsGuard,
  nextStep,
  previewGuard,
  secretsGuard,
  verdict,
  type ChangedFile,
} from '../src/features/releases/guards.js';

const file = (
  path: string,
  added: string[],
  status: ChangedFile['status'] = 'modified',
): ChangedFile => ({
  path,
  status,
  binary: false,
  patch: `@@ -1,0 +10,${added.length} @@\n${added.map((l) => `+${l}`).join('\n')}`,
});

describe('addedLines', () => {
  it('numbers the added lines in the new file', () => {
    expect(addedLines('@@ -1,2 +1,3 @@\n same\n-gone\n+new\n same')).toEqual([
      { line: 2, text: 'new' },
    ]);
  });
});

describe('secrets guard', () => {
  it('finds a key by its shape, names file, line and kind, never the value', () => {
    const value = 'sk_live_' + 'a'.repeat(24);
    const result = secretsGuard([file('src/pay.ts', ['const ok = 1;', `const key = '${value}';`])]);
    expect(result.passed).toBe(false);
    expect(result.findings).toEqual([
      { code: 'secrets.found', file: 'src/pay.ts', line: 11, what: 'payment_key' },
    ]);
    expect(JSON.stringify(result)).not.toContain(value);
  });
  it('refuses a committed .env, lets .env.example pass, and refuses what it cannot read', () => {
    expect(secretsGuard([file('.env', ['A=b'])]).findings[0]!.code).toBe('secrets.env_file');
    expect(secretsGuard([file('.env.example', ['API_KEY='])]).passed).toBe(true);
    expect(
      secretsGuard([{ path: 'big.ts', status: 'added', patch: null, binary: false }]).findings[0]!
        .code,
    ).toBe('secrets.unreadable');
  });
  it('lets placeholders and environment reads pass', () => {
    expect(
      secretsGuard([
        file('a.ts', [
          "password: 'changeme'",
          'apiKey = process.env.KEY',
          "token: 'your-token-here'",
        ]),
      ]).passed,
    ).toBe(true);
    expect(secretsGuard([file('a.ts', ["password = 'Zq8!rT4p9wLm'"])]).passed).toBe(false);
  });
});

describe('migrations guard', () => {
  it('refuses a destructive migration and passes an additive one', () => {
    expect(
      migrationsGuard(
        [file('db/migrations/0002.sql', ['ALTER TABLE books ADD COLUMN notes text;'])],
        [],
      ).passed,
    ).toBe(true);
    const refused = migrationsGuard(
      [file('db/migrations/0003.sql', ['ALTER TABLE "books" DROP COLUMN "notes";'])],
      [],
    );
    expect(refused.findings[0]).toMatchObject({
      code: 'migrations.destructive',
      file: 'db/migrations/0003.sql',
      what: 'drop_column',
    });
    for (const sql of [
      'DROP TABLE orders;',
      'TRUNCATE orders;',
      'DELETE FROM orders;',
      'ALTER TABLE t ALTER COLUMN c TYPE int;',
    ]) {
      expect(migrationsGuard([file('migrations/x.sql', [sql])], []).passed, sql).toBe(false);
    }
    expect(
      migrationsGuard([file('migrations/x.sql', ['DELETE FROM orders WHERE id = 1;'])], []).passed,
    ).toBe(true);
    expect(
      migrationsGuard(
        [file('migrations/x.sql', ['ALTER TABLE t ALTER COLUMN c DROP NOT NULL;'])],
        [],
      ).passed,
    ).toBe(true);
  });
  it('lets a declared destruction pass, only alone in its change', () => {
    const drop = file('migrations/0004.sql', ['DROP TABLE legacy;']);
    expect(
      migrationsGuard(
        [drop, file('pono.yaml', ['declared_destructions:'])],
        ['migrations/0004.sql'],
      ).passed,
    ).toBe(true);
    const crowded = migrationsGuard(
      [drop, file('pono.yaml', ['x']), file('src/a.ts', ['x'])],
      ['migrations/0004.sql'],
    );
    expect(crowded.findings[0]!.code).toBe('migrations.declared_not_alone');
  });
  it('reads the declared destructions of pono.yaml', () => {
    expect(
      declaredDestructions(
        'version: 1\nname: x\nrelease:\n  declared_destructions:\n    - migrations/0004.sql\n    - file: "db/0005.sql"\n',
      ),
    ).toEqual(['migrations/0004.sql', 'db/0005.sql']);
    expect(
      declaredDestructions('version: 1\nname: x\nrelease:\n  declared_destructions: []\n'),
    ).toEqual([]);
    // The release mode never reads from the repository: such a file declares nothing.
    expect(
      declaredDestructions(
        'version: 1\nname: x\nrelease:\n  mode: bypass\n  declared_destructions: [a.sql]\n',
      ),
    ).toEqual([]);
    expect(declaredDestructions(null)).toEqual([]);
  });
});

describe('preview guard', () => {
  it('blocks without a preview of this commit, or when it failed', () => {
    expect(previewGuard(null).findings[0]!.code).toBe('preview.missing');
    expect(previewGuard({ status: 'failed' }).passed).toBe(false);
    expect(previewGuard({ status: 'succeeded' }).passed).toBe(true);
  });
});

describe('verdict and next step, by mode (D-006)', () => {
  const ok = { guard: 'migrations' as const, passed: true, findings: [] };
  const badMigration = { guard: 'migrations' as const, passed: false, findings: [{ code: 'x' }] };
  const badSecret = { guard: 'secrets' as const, passed: false, findings: [{ code: 'x' }] };
  it('refuses a secret in every mode', () => {
    for (const mode of ['ask', 'auto', 'bypass'] as const)
      expect(verdict([badSecret], mode)).toBe('refused');
  });
  it('only warns about other guards in bypass', () => {
    expect(verdict([badMigration], 'ask')).toBe('refused');
    expect(verdict([badMigration], 'auto')).toBe('refused');
    expect(verdict([badMigration], 'bypass')).toBe('warned');
  });
  it('waits for a person in ask, ships when green in auto, ships in bypass', () => {
    expect(nextStep(verdict([ok], 'ask'), 'ask')).toBe('waiting');
    expect(nextStep(verdict([ok], 'auto'), 'auto')).toBe('ship');
    expect(nextStep(verdict([badMigration], 'bypass'), 'bypass')).toBe('ship');
    expect(nextStep('refused', 'bypass')).toBe('refused');
  });
});

describe('the secrets guard knows the common key shapes (051, from Gitleaks)', () => {
  // Assembled at run time: no string in the repository looks like a real key.
  const r = (n: number, chars = 'abcdef0123456789') =>
    Array.from({ length: n }, (_, i) => chars[(i * 7) % chars.length]).join('');
  const samples: [string, string][] = [
    ['cloud_api_key', 'AI' + 'za' + r(35, 'AbCdEf012345')],
    ['code_host_token', 'gl' + 'pat-' + r(20, 'AbCd0123')],
    ['email_api_key', 'S' + 'G.' + r(22, 'AbCd0123') + '.' + r(43, 'AbCd0123')],
    ['email_api_key', 'r' + 'e_' + r(8, 'AbCd0123') + '_' + r(20, 'AbCd0123')],
    ['sms_api_key', 'S' + 'K' + r(32)],
    ['package_registry_token', 'n' + 'pm_' + r(36, 'AbCd0123')],
    ['ai_api_key', 'h' + 'f_' + r(34, 'AbCd0123')],
    ['commerce_token', 'sh' + 'pat_' + r(32)],
    ['payment_key', 'FLW' + 'SECK-' + r(32) + '-X'],
    ['chat_webhook', 'https://hooks.' + 'slack.com/services/' + r(30, 'ABC123/')],
    ['private_key', '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----'],
  ];
  it.each(samples)('finds a %s', (kind, value) => {
    const result = secretsGuard([file('src/config.ts', [`const v = "${value}";`])]);
    expect(result.passed).toBe(false);
    expect(result.findings[0]).toMatchObject({ code: 'secrets.found', what: kind });
  });
});

describe('no false alarm on ordinary code (051)', () => {
  it('lets a snake_case name that starts with re_ through', () => {
    const result = secretsGuard([
      file('src/form.ts', ['const re_validate_userinputhandler = (v: string) => v.trim();']),
    ]);
    expect(result.passed).toBe(true);
  });
});

describe('the dependencies guard (051)', () => {
  it('reads the exact packages of npm, pnpm and yarn lockfiles', () => {
    const npm = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'site' },
        'node_modules/minimist': { version: '1.2.5' },
        'node_modules/a/node_modules/@scope/b': { version: '2.0.0' },
        'node_modules/local': { link: true },
      },
    });
    expect(lockedPackages('package-lock.json', npm)).toEqual([
      { name: 'minimist', version: '1.2.5' },
      { name: '@scope/b', version: '2.0.0' },
    ]);
    const pnpm = [
      "lockfileVersion: '9.0'",
      'packages:',
      '  minimist@1.2.5:',
      '    resolution: {integrity: sha512-x}',
      "  '@scope/b@2.0.0(react@19.0.0)':",
      '    resolution: {integrity: sha512-y}',
    ].join('\n');
    expect(lockedPackages('pnpm-lock.yaml', pnpm)).toEqual([
      { name: 'minimist', version: '1.2.5' },
      { name: '@scope/b', version: '2.0.0' },
    ]);
    const yarn = [
      'minimist@^1.2.0:',
      '  version "1.2.5"',
      '',
      '"@scope/b@^2":',
      '  version "2.0.0"',
    ].join('\n');
    expect(lockedPackages('yarn.lock', yarn)).toEqual([
      { name: 'minimist', version: '1.2.5' },
      { name: '@scope/b', version: '2.0.0' },
    ]);
  });

  it('fails on a critical flaw, shows a high one, and never blocks when it could not check', () => {
    const advisories = [
      {
        name: 'minimist',
        version: '1.2.5',
        id: 'GHSA-xvch-5gv4-984h',
        severity: 'critical' as const,
      },
      { name: 'lodash', version: '4.17.15', id: 'GHSA-p6mc-m468-83gw', severity: 'high' as const },
    ];
    const failed = dependenciesGuard('pnpm-lock.yaml', advisories);
    expect(failed.passed).toBe(false);
    expect(failed.findings.map((f) => f.code)).toEqual([
      'dependencies.critical',
      'dependencies.high',
    ]);
    expect(failed.findings[0]!.what).toBe('minimist@1.2.5 (GHSA-xvch-5gv4-984h)');
    expect(dependenciesGuard('pnpm-lock.yaml', [advisories[1]!]).passed).toBe(true);
    expect(dependenciesGuard('pnpm-lock.yaml', null)).toMatchObject({
      passed: true,
      findings: [{ code: 'dependencies.unchecked' }],
    });
    expect(dependenciesGuard(null, null)).toMatchObject({ passed: true, findings: [] });
  });

  it('refuses a critical flaw in Auto only, and warns where the person decides', () => {
    const flaw = [{ guard: 'dependencies' as const, passed: false, findings: [] }];
    expect(verdict(flaw, 'auto')).toBe('refused');
    expect(verdict(flaw, 'ask')).toBe('warned');
    expect(verdict(flaw, 'bypass')).toBe('warned');
    expect(nextStep(verdict(flaw, 'ask'), 'ask')).toBe('waiting');
    // A secret still refuses in every mode, flaw or not.
    expect(verdict([...flaw, { guard: 'secrets', passed: false, findings: [] }], 'bypass')).toBe(
      'refused',
    );
  });
});

describe('a known malicious package (051)', () => {
  it('refuses in every mode, bypass included', () => {
    const guard = dependenciesGuard('package-lock.json', [
      { name: 'evil', version: '1.0.0', id: 'MAL-2025-1', severity: 'critical', malicious: true },
    ]);
    expect(guard.findings[0]).toMatchObject({ code: 'dependencies.malicious' });
    for (const mode of ['ask', 'auto', 'bypass'] as const)
      expect(verdict([guard], mode)).toBe('refused');
  });
});

describe('a flaw in a development tool never ships (061, D-071)', () => {
  const pnpm = [
    "lockfileVersion: '9.0'",
    'importers:',
    '  .:',
    '    dependencies:',
    '      react:',
    '        specifier: ^19.0.0',
    '        version: 19.0.0',
    '    devDependencies:',
    '      vite-plugin:',
    '        specifier: ^1.0.0',
    '        version: 1.0.0(react@19.0.0)',
    'packages:',
    '  react@19.0.0:',
    '    resolution: {integrity: sha512-a}',
    '  shared@2.0.0:',
    '    resolution: {integrity: sha512-b}',
    '  cross-spawn@7.0.6:',
    '    resolution: {integrity: sha512-c}',
    '  vite-plugin@1.0.0:',
    '    resolution: {integrity: sha512-d}',
    'snapshots:',
    '  react@19.0.0:',
    '    dependencies:',
    '      shared: 2.0.0',
    '  shared@2.0.0: {}',
    '  cross-spawn@7.0.6: {}',
    '  vite-plugin@1.0.0(react@19.0.0):',
    '    dependencies:',
    '      cross-spawn: 7.0.6',
    '      shared: 2.0.0',
    '',
  ].join('\n');

  it('reads which packages only development installs, in pnpm and npm lockfiles', () => {
    const dev = (list: { name: string; dev?: boolean }[]) =>
      list
        .filter((p) => p.dev)
        .map((p) => p.name)
        .sort();
    expect(dev(lockedPackages('pnpm-lock.yaml', pnpm))).toEqual(['cross-spawn', 'vite-plugin']);
    const npm = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'site' },
        'node_modules/react': { version: '19.0.0' },
        'node_modules/cross-spawn': { version: '7.0.6', dev: true },
      },
    });
    expect(dev(lockedPackages('package-lock.json', npm))).toEqual(['cross-spawn']);
    // A file that does not read: nothing is taken for development.
    expect(dev(lockedPackages('pnpm-lock.yaml', 'packages:\n  a@1.0.0:\n  : [\n'))).toEqual([]);
  });

  it('shows a critical flaw of a development tool without refusing; production and malice still refuse', () => {
    const packages = lockedPackages('pnpm-lock.yaml', pnpm);
    const flaw = (name: string, version: string, extra = {}) => ({
      name,
      version,
      id: `GHSA-${name}`,
      severity: 'critical' as const,
      ...extra,
    });
    const dev = dependenciesGuard('pnpm-lock.yaml', [flaw('cross-spawn', '7.0.6')], packages);
    expect(dev.passed).toBe(true);
    expect(dev.findings).toEqual([
      expect.objectContaining({
        code: 'dependencies.critical_dev',
        what: expect.stringContaining('development only'),
      }),
    ]);
    expect(dependenciesGuard('pnpm-lock.yaml', [flaw('shared', '2.0.0')], packages).passed).toBe(
      false,
    );
    expect(
      dependenciesGuard(
        'pnpm-lock.yaml',
        [flaw('cross-spawn', '7.0.6', { malicious: true, id: 'MAL-1' })],
        packages,
      ).passed,
    ).toBe(false);
  });
});
