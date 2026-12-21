# Docker and debugging

| Problem | What to do |
| --- | --- |
| A VPN takes over `localhost` | Use `127.0.0.1`; containers call each other by name |
| Signed in as the wrong person | Browsers share cookies between ports; sign out |
| A build stops downloading packages | Check the network or proxy, then run `build` again |
| NHTSA is blocked | `NHTSA_OFFLINE=1`, then `up` |
| A service seems stale | `node scripts/stack.mjs refresh <repo>` |
| The first calls after a start time out | Try again; services warm up |
| Docker's disk is full | Remove unused images and build cache from Docker Desktop; keep the volumes if you want your data |

## A network that inspects HTTPS (SELF_SIGNED_CERT_IN_CHAIN)

`build` checks this first, in a few seconds, and stops with what to do. The certificate is the file `NODE_EXTRA_CA_CERTS` names, or on a Mac with none named, what is installed in the System keychain (`GARAGE_NO_SYSTEM_CA=1` leaves it alone). It reaches the local npm registry, every image that downloads, and Java's own trust list in the vehicles service. If a fetch still fails, export your network's root certificate from Keychain Access as PEM and name that file. `GARAGE_SKIP_PREFLIGHT=1` skips the check.

## Memory

Docker needs about 8 GB while building. Build one repo at a time if the computer is short (`build <repo>`).

## A Mac

The commands are the same. The stack has been run on Windows only; a Mac has not been tried.

## Seeing the calls

```
node scripts/stack.mjs debug            # live changes, call logging, debugger ports
node scripts/stack.mjs dev --debug=all  # GraphQL and REST calls in the logs
```

A page is drawn on a server, so the browser's network tab does not show the gateway calls; the logs of `web` and `screens` do, with the trace id. A value under a key like `token` or `secret` is hidden; everything else is printed, license numbers included, so use it on your own computer only. More in [live changes and debugging](debugging.md).
