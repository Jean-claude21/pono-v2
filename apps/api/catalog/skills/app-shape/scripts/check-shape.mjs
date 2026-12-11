#!/usr/bin/env node
// The shape of a Pono app (skill app-shape): one folder per feature with its README, thin routes,
// no feature reaching into another's internals. Run before a pull request: `node scripts/check-shape.mjs`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const problems = [];
const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
      })
    : [];

for (const file of ['pono.yaml', 'AGENTS.md', 'PRODUCT.md', '.pono/plan.yaml'])
  if (!existsSync(join(root, file))) problems.push(`${file} is missing.`);

const featuresDir = join(root, 'src/features');
const features = existsSync(featuresDir)
  ? readdirSync(featuresDir).filter((f) => statSync(join(featuresDir, f)).isDirectory())
  : [];
for (const feature of features) {
  const readme = join(featuresDir, feature, 'README.md');
  if (!existsSync(readme)) problems.push(`src/features/${feature}/README.md is missing.`);
  else if (readFileSync(readme, 'utf8').split('\n').length > 40)
    problems.push(`src/features/${feature}/README.md is over 40 lines: keep it short.`);
}

const importRe = /from\s+['"]([^'"]+)['"]/g;
for (const file of walk(join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f))) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const text = readFileSync(file, 'utf8');
  if (rel.startsWith('src/routes/') && /\b(SELECT|INSERT|UPDATE|DELETE)\s/.test(text))
    problems.push(`${rel}: SQL in a route; move it to its feature.`);
  const own = /^src\/features\/([^/]+)\//.exec(rel)?.[1];
  for (const [, spec] of text.matchAll(importRe)) {
    const target = /features\/([^/'"]+)\/(.+)$/.exec(spec);
    if (!target) continue;
    const [, other, inner] = target;
    if (other !== own && !/^(server|index)(\.tsx?)?$/.test(inner))
      problems.push(
        `${rel}: imports features/${other}/${inner}; go through its server.ts or index.ts.`,
      );
  }
}

if (problems.length) {
  console.error(`The app shape is not respected (skill app-shape):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(
  features.length
    ? `App shape respected: ${features.length} feature${features.length > 1 ? 's' : ''}, each with its README.`
    : 'App shape respected: no feature yet; the first one goes in src/features/<name>/ with its README.',
);
