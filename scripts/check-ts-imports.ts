// Guard the Node 24 runtime convention: a relative import must name the file
// that exists on disk. Node 24 runs TypeScript by stripping types and does not
// rewrite import specifiers, so a relative `./x.js` that actually resolves to
// `./x.ts` throws ERR_MODULE_NOT_FOUND under plain `node` (no tsx, no loader).
//
// Flag any relative import/export whose `.js` / `.mjs` / `.cjs` specifier has a
// sibling TypeScript source (`.ts` / `.mts` / `.cts`) on disk — that specifier
// names a file that is not there. Package specifiers are untouched: they keep
// the `./*.js` export map, which resolves from outside the package.
//
// This runs under `node scripts/check-ts-imports.ts`, so it is itself subject
// to the rule it enforces.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const IMPORT_ERROR = 'use .ts import names; Node 24 strips types';

const SCANNED_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];

// A `.js`-family specifier maps to its TypeScript sibling. If that sibling
// exists, the `.js` specifier resolves to nothing under plain node.
const JS_TO_TS: Record<string, string> = { '.js': '.ts', '.mjs': '.mts', '.cjs': '.cts' };

// `from '...'`, bare `import '...'`, and dynamic `import('...')`, relative only.
const RELATIVE_SPECIFIER = /\b(?:from|import)\s*\(?\s*(['"])(\.\.?\/[^'"]+)\1/g;

export type ImportHit = { line: number; match: string };

export function findBadImports(file: string, content: string): ImportHit[] {
  const hits: ImportHit[] = [];
  const dir = dirname(file);
  content.split('\n').forEach((text, index) => {
    RELATIVE_SPECIFIER.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = RELATIVE_SPECIFIER.exec(text)) !== null) {
      const specifier = match[2] ?? '';
      for (const [js, ts] of Object.entries(JS_TO_TS)) {
        if (!specifier.endsWith(js)) continue;
        const tsSpecifier = `${specifier.slice(0, -js.length)}${ts}`;
        if (existsSync(resolve(dir, tsSpecifier))) {
          hits.push({ line: index + 1, match: specifier });
        }
        break;
      }
    }
  });
  return hits;
}

export function trackedCodeFiles(): string[] {
  return execSync('git ls-files -z', { encoding: 'utf8' })
    .split('\u0000')
    .filter(Boolean)
    .filter((file) => SCANNED_EXTENSIONS.some((extension) => file.endsWith(extension)));
}

export type ImportFailure = ImportHit & { file: string };

export function collectBadImports(files: string[] = trackedCodeFiles()): ImportFailure[] {
  const failures: ImportFailure[] = [];
  for (const file of files) {
    for (const hit of findBadImports(file, readFileSync(file, 'utf8'))) {
      failures.push({ file, ...hit });
    }
  }
  return failures;
}

function main(): void {
  const failures = collectBadImports();
  if (failures.length > 0) {
    console.error(`\n\u2716 ts-import-names: ${IMPORT_ERROR}`);
    for (const failure of failures) {
      console.error(`  ${failure.file}:${failure.line}  found "${failure.match}"`);
    }
    process.exit(1);
  }
  console.log('\u2713 ts-import-names: none');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
