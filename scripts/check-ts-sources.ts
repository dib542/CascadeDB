// Keep one language under scripts/, src/, and tests/: TypeScript. Node 24 runs
// it by stripping types, so every script here runs with plain `node` and no
// tsx. A hand-written .mjs / .js / .cjs source would need a separate runtime
// story, so flag any that appears. Root config files (e.g. eslint.config.mjs)
// live outside these trees and are not covered.
//
// This is a file-extension rule; the import-specifier rule is check-ts-imports.
import { execSync } from 'node:child_process';

export const TS_ONLY_ERROR = 'write TypeScript; Node 24 strips types';

const ROOTS = ['scripts/', 'src/', 'tests/'];
const BANNED_EXTENSIONS = ['.mjs', '.cjs', '.js'];

export function nonTypeScriptSources(): string[] {
  return execSync('git ls-files -z', { encoding: 'utf8' })
    .split('\u0000')
    .filter(Boolean)
    .filter((file) => ROOTS.some((root) => file.startsWith(root)))
    .filter((file) => BANNED_EXTENSIONS.some((extension) => file.endsWith(extension)));
}

function main(): void {
  const offenders = nonTypeScriptSources();
  if (offenders.length > 0) {
    console.error(`\n\u2716 ts-only-sources: ${TS_ONLY_ERROR}`);
    for (const file of offenders) console.error(`  ${file}`);
    process.exit(1);
  }
  console.log('\u2713 ts-only-sources: none');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
