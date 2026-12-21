# Getting started

You need Docker, Node 24 or newer and Git. Java is only needed to build the vehicles service outside Docker.

```
mkdir garage && cd garage
git clone https://github.com/garage-sdui/stack.git
cd stack
node scripts/clone-all.mjs      # the other repos, next to this one
node scripts/stack.mjs build    # packages and images; several minutes the first time
node scripts/stack.mjs up       # everything, and waits until it is ready
```

Then:

1. Open <http://127.0.0.1:5200> and sign in as **Dana**, a manager at Northside Bakery. Open a vehicle: the page joins data from two teams.
2. Sign out and sign in as **Lee**, a driver. He gets the default layout with no costs and no Drivers page.
3. Sign in as **Priya**, a manager at Harbor Florist. She sees none of Northside's vehicles.
4. Open the Studio, <http://127.0.0.1:5300>, as **Vera** (vehicles team). Open `vehicles.help`, change some text, and press **Open a pull request**. Locally that is a branch in a clone under `stack/.generated/repos`; nothing changes for users until it is merged and released. See [the Studio](studio.md).

## Who is who

| Person | Business | Can |
| --- | --- | --- |
| Dana | Northside Bakery | Everything at Northside, license numbers included |
| Lee | Northside Bakery | See Northside's vehicles, open his own, ask for service. No costs or license numbers |
| Priya | Harbor Florist | Everything at Harbor, nothing at Northside |
| Sam | Platform team | Release anything, edit app profiles |
| Vera | Vehicles team | `vehicles.*` and `drivers.*` screens |
| Uma | Upkeep team | `upkeep.*` screens |

## Addresses

| What | Address |
| --- | --- |
| Website | http://127.0.0.1:5200 |
| Phone app, in a browser | http://127.0.0.1:5250 |
| Studio | http://127.0.0.1:5300 |
| Gateway (GraphQL) | http://127.0.0.1:5400/graphql |
| Screen service (dev; staging 5411, production 5412 with `up --envs`) | http://127.0.0.1:5410 |
| Flags | http://127.0.0.1:5420 |
| Traces | http://127.0.0.1:16686 |
| Local npm registry | http://127.0.0.1:4873 |

Use `127.0.0.1`, not `localhost`: a VPN can take the name over.

## When something does not start

- `node scripts/stack.mjs status` shows what is running and `node scripts/stack.mjs logs <service>` follows it.
- The first calls after a start or a rebuild are slow; try again once.
- A publish job that keeps failing says why in its log, such as `docker logs garage-vehicles-publish-1`.
- Without the internet: set `NHTSA_OFFLINE=1` before `up`, and the two team services use recorded answers.
- `node scripts/stack.mjs reset` deletes the stored data; run `up` again afterwards.
