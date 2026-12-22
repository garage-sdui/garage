#!/usr/bin/env node
// Adds a team's module to the app profiles of the running stack, and keeps everything else in them. A stack that has
// run before keeps its own profiles, so a line added to screens/profiles/*.json does not reach it.
//
//   node scripts/add-module.mjs fuel                 the website and the phone app
//   node scripts/add-module.mjs fuel garage-web      one app
const [module, ...only] = process.argv.slice(2);
if (!module) {
  console.error('Say which module: node scripts/add-module.mjs fuel');
  process.exit(1);
}
const apps = only.length > 0 ? only : ['garage-web', 'garage-driver'];
const profiles = 'http://127.0.0.1:5410/registry/profiles';
try {
  // Which modules an app has is the platform team's call: Sam.
  const signIn = await fetch('http://127.0.0.1:5430/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: 'sam' }) });
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${(await signIn.json()).token}` };
  const known = (await (await fetch('http://127.0.0.1:5410/registry/modules', { headers })).json()).map((m) => m.id);
  if (!known.includes(module)) throw new Error(`No team has published a module "${module}". There are: ${known.join(', ')}.`);
  const saved = await (await fetch(profiles, { headers })).json();
  for (const app of apps) {
    const found = saved.find((p) => p.app === app);
    if (!found) throw new Error(`There is no profile "${app}".`);
    const { id: _id, version: _version, ...profile } = found;
    if (profile.modules.some((m) => m.id === module)) {
      console.log(`· ${app} already has ${module}`);
      continue;
    }
    const r = await fetch(`${profiles}/${app}`, { method: 'PUT', headers, body: JSON.stringify({ profile: { ...profile, modules: [...profile.modules, { id: module, enabled: true }] } }) });
    if (!r.ok) throw new Error(`${app}: ${r.status} ${await r.text()}`);
    console.log(`✓ ${module} added to ${app}`);
  }
} catch (error) {
  console.error(`✗ ${error.message === 'fetch failed' ? 'The stack is not answering. Start it first: node scripts/stack.mjs up' : error.message}`);
  process.exit(1);
}
