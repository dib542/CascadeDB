// Node 24 strips types in this checkout and in path-linked installs, but it
// refuses to strip files under node_modules. A git or tarball install therefore
// needs .js companions beside the shipped .ts source. This writer is invoked
// from prepare / prepack so the packed tarball already contains them.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const RELATIVE_TS_SPECIFIER = /\b((?:from|import)\s*\(?\s*['"])(\.\.?\/[^'"]+)\.ts(['"])/g;

export function emitRuntime(srcDir: string): string[] {
  const written: string[] = [];
  for (const name of readdirSync(srcDir)) {
    if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue;
    const js = stripTypeScriptTypes(readFileSync(join(srcDir, name), 'utf8')).replace(
      RELATIVE_TS_SPECIFIER,
      '$1$2.js$3',
    );
    const out = join(srcDir, `${name.slice(0, -3)}.js`);
    writeFileSync(out, js);
    written.push(out);
  }
  return written;
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  emitRuntime(join(root, 'src'));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
