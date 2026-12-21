// The Studio has no GitHub on this computer: a change there becomes a commit on a branch in a copy of the team's
// repository. When the team's folder is its own repository the copy is a clone; when the product is kept as one
// repository, the copy is a new repository holding that folder's files.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';

const git = (args, cwd) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
};

export function studioRepo(source, dest) {
  if (existsSync(join(source, '.git'))) return git(['clone', '--quiet', '--local', source, dest]);
  cpSync(source, dest, { recursive: true, filter: (path) => basename(path) !== 'node_modules' });
  git(['init', '--quiet', '-b', 'main'], dest);
  git(['add', '-A'], dest);
  git(['-c', 'user.name=Garage', '-c', 'user.email=garage@localhost', 'commit', '--quiet', '-m', 'The files as they are'], dest);
}
