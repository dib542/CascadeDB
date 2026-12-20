// Git hooks belong to this checkout. Skip husky when the package is installed
// as a dependency (tarball, git URL, or path) so a consumer install never
// fails if husky is absent, and never writes hooks into someone else's repo.
// Always materialize .js companions so a later pack (git-dep or npm pack)
// ships a Node 24-runnable runtime under node_modules.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitRuntime } from './emitRuntime.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

emitRuntime(join(root, 'src'));

function installedAsDependency(): boolean {
  if (root.split(sep).includes('node_modules')) return true;
  if (!existsSync(join(root, '.git'))) return true;
  const initCwd = process.env.INIT_CWD;
  return initCwd !== undefined && resolve(initCwd) !== root;
}

function huskyAvailable(): boolean {
  try {
    createRequire(import.meta.url).resolve('husky');
    return true;
  } catch {
    return false;
  }
}

if (installedAsDependency() || !huskyAvailable()) {
  process.exit(0);
}

const { default: husky } = await import('husky');
husky();
