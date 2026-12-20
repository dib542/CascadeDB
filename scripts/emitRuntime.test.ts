import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { emitRuntime } from './emitRuntime.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');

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

  it('emits every real src module so Node 24 can load each companion', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cascade-emit-src-'));
    try {
      const sources = readdirSync(srcDir).filter(
        (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
      );
      for (const name of sources) {
        cpSync(join(srcDir, name), join(dir, name));
      }
      symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));

      const written = emitRuntime(dir).sort();
      expect(written.map((path) => path.slice(dir.length + 1))).toEqual(
        sources.map((name) => `${name.slice(0, -3)}.js`).sort(),
      );

      for (const js of written) {
        await expect(import(pathToFileURL(js).href)).resolves.toBeTypeOf('object');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
