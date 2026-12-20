import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emitRuntime } from './emitRuntime.ts';

describe('emitRuntime', () => {
  it('writes stripped .js with relative specifiers rewritten, skipping tests', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cascade-emit-'));
    writeFileSync(
      join(dir, 'mod.ts'),
      `import type { X } from './types.ts';\nimport { y } from './y.ts';\nexport const n: number = y;\n`,
    );
    writeFileSync(join(dir, 'y.ts'), `export const y: number = 1;\n`);
    writeFileSync(join(dir, 'mod.test.ts'), `import { n } from './mod.ts';\n`);

    const written = emitRuntime(dir)
      .map((path) => path.slice(dir.length + 1))
      .sort();
    expect(written).toEqual(['mod.js', 'y.js']);

    const modJs = readFileSync(join(dir, 'mod.js'), 'utf8');
    expect(modJs).toContain("from './y.js'");
    expect(modJs).not.toContain("from './types.ts'");
    expect(modJs).not.toContain("from './y.ts'");
    expect(modJs).not.toContain(': number');
  });
});
