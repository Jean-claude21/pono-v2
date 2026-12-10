import { describe, expect, it } from 'vitest';
import { touchedPages } from '../src/features/devloop/domain.js';
import { shotCommand } from '../src/features/devloop/shot.js';

describe('the page a task touched (104)', () => {
  it('reads it from the route files, leaving out layouts and dynamic routes', () => {
    expect(touchedPages(['src/routes/index.tsx', 'src/content.ts'])).toEqual(['/']);
    expect(
      touchedPages([
        'src/routes/services.tsx',
        'src/routes/blog.$slug.tsx',
        'src/routes/__root.tsx',
        'src/routes/blog.index.tsx',
      ]),
    ).toEqual(['/services', '/blog']);
    expect(
      touchedPages([
        'app/(marketing)/pricing/page.tsx',
        'app/api/x/route.ts',
        'pages/about.tsx',
        'src/pages/contact.astro',
      ]),
    ).toEqual(['/pricing', '/about', '/contact']);
    expect(touchedPages(['about.html'])).toEqual(['/about.html']);
    expect(touchedPages(['README.md', 'src/lib/x.ts'])).toEqual([]);
  });

  it('captures the page online for « before », the preview for « after »', () => {
    expect(
      shotCommand({ base: 'https://site.example/', path: '/tarifs', device: 'desktop' }),
    ).toContain('https://site.example/tarifs');
    expect(shotCommand({ port: 5173, path: '/', device: 'mobile' })).toContain(
      'http://127.0.0.1:5173/',
    );
  });
});
