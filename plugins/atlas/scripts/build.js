import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILDS } from './builds.js';

const { npm_config_legacy_peer_deps: inheritedLegacyPeerDeps, ...childEnv } = process.env;
const atlasDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(name, command, status) {
  console.error(`[atlas-build] ERROR: ${name}: ${command} failed`);
  process.exit(status || 1);
}

function runNpm(name, cwd, args) {
  const result = spawnSync('npm', args, { cwd, stdio: 'inherit', env: childEnv });
  if (result.status !== 0) fail(name, `npm ${args.join(' ')}`, result.status);
}

function findScript(name, cwd, candidates) {
  const { scripts = {} } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const found = candidates.find((candidate) => scripts[candidate]);
  if (!found) fail(name, `no script of ${candidates.join(', ')}`, 1);
  return found;
}

function buildEntry(build) {
  const cwd = join(atlasDir, build.dir);
  console.log(`[atlas-build] ${build.name}`);
  runNpm(build.name, cwd, build.install);
  if (build.scripts) {
    runNpm(build.name, cwd, ['run', findScript(build.name, cwd, build.scripts)]);
  }
  if (build.out && !existsSync(join(cwd, build.out, build.entry))) {
    fail(build.name, `find ${build.out}/${build.entry}`, 1);
  }
}

BUILDS.forEach(buildEntry);
console.log('[atlas-build] plugins/atlas');
runNpm('plugins/atlas', atlasDir, ['install']);
