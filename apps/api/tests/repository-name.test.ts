import { describe, expect, it } from 'vitest';
import { repositoryName } from '../src/features/agents/mcp.js';

/** 134, real test: assistants pass the name as the person says it. */
describe('a repository name from the person’s words', () => {
  it('turns a spoken name into a slug', () => {
    expect(repositoryName('Mon Pressing')).toBe('mon-pressing');
    expect(repositoryName('Pressing Élégance & Fils')).toBe('pressing-elegance-fils');
    expect(repositoryName('mon-pressing')).toBe('mon-pressing');
    expect(repositoryName('  Café   2027 ')).toBe('cafe-2027');
  });

  it('keeps 39 characters at most and refuses a name with nothing to keep', () => {
    expect(repositoryName('a'.repeat(60))).toHaveLength(39);
    expect(() => repositoryName('!!!')).toThrow();
  });
});
