import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stagedCommand } from '../src/features/devloop/domain.js';

/** 137: a change made only of deleted files was « nothing changed », and never reached dev. */
describe('the changes a push sends (137)', () => {
  it('counts a deleted file', () => {
    const home = mkdtempSync(join(tmpdir(), 'pono-push-'));
    const dir = join(home, 'work', 'probe');
    mkdirSync(dir, { recursive: true });
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], {
        cwd: dir,
      });
    git('init', '--quiet');
    writeFileSync(join(dir, 'keep.ts'), 'export {}\n');
    writeFileSync(join(dir, 'gone.ts'), 'export const x = 1;\n');
    git('add', '-A');
    git('commit', '--quiet', '-m', 'start');
    rmSync(join(dir, 'gone.ts'));
    const out = execFileSync('sh', ['-c', stagedCommand('owner/probe')], {
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    const files = out
      .split('\n')
      .filter((l) => l.startsWith('{'))
      .map((l) => JSON.parse(l) as { path: string; content: string });
    expect(files).toEqual([{ path: 'gone.ts', content: '' }]);
  });
});
