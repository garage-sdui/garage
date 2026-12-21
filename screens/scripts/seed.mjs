// Publishes the app profiles (the platform team's own files) to the registry. Runs once the services are up.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const screens = process.env.SCREENS_URL ?? 'http://127.0.0.1:5410';
const identity = process.env.IDENTITY_URL ?? 'http://127.0.0.1:5430';
const dir = process.env.PROFILES_DIR ?? 'profiles';

async function once() {
  const t = await fetch(`${identity}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-platform', secret: process.env.TEAM_SECRET ?? 'local-team-secret' }) });
  if (!t.ok) throw new Error(`identity answered ${t.status}`);
  const { token } = await t.json();
  // A profile that is already in the registry is the platform team's to change in the studio: the file only starts one.
  const have = await fetch(`${screens}/registry/profiles`, { headers: { authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const known = new Set(have.map((p) => p.app));
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const profile = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    if (known.has(profile.app)) {
      console.log(`profile ${profile.app} already published, left as it is`);
      continue;
    }
    const r = await fetch(`${screens}/registry/profiles/${profile.app}`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ profile }) });
    if (!r.ok) throw new Error(`profile ${profile.app}: ${r.status} ${await r.text()}`);
    console.log(`profile ${profile.app} published`);
  }
}
for (let i = 0; i < 40; i += 1) {
  try { await once(); process.exit(0); } catch (e) { console.log(`waiting: ${e.message}`); await new Promise((r) => setTimeout(r, 3000)); }
}
process.exit(1);
