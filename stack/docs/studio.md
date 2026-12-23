# The Studio

<http://127.0.0.1:5300>. Sign in as **Vera** (vehicles and drivers), **Uma** (upkeep) or **Sam** (everything). Dana can look but not change.

| Page | Does |
| --- | --- |
| Screens | Every screen by module: live version, rolling out, newest, last change |
| A screen | The editor |
| New screen | A title, a name and a module; published with just a heading, then opens in the editor |
| Profiles | Which modules each app shows (platform team) |
| Graph | Every team's types and who owns them |
| Components | Every component with an example, when it first drew, and its fallback |

## The editor

- **Outline**: move, remove, add a component, change its props in a form made from its schema.
- **JSON**: the whole screen, checked as you type against the live graph.
- **Data**: every path the query returns, with its value.
- **Preview**: the app's renderer, with real data, as a chosen person and app version. It runs queries only, never a mutation.
- **Compare with another environment**, and line-by-line compare with any version.
- **Publish as v2** (the next number) appears once you change something. It checks the edit, stores it as a new version and makes it live. Set the share below 100 to roll it out first.
- **Publish, Roll out, Stop rollout, Roll back, Retire, Take down** act on versions that already exist, and each goes in the change log. Production takes releases only.

### Your repo does not get the edit

An edit published here is in the screen service only. The file in your team's repo stays as it was, so the next `npm run publish:local` (or a release from a merge) puts the repo's version back. To keep an edit, copy the **JSON** tab into the screen's file and commit it. For a new screen, also add its name to `screens` in `module.json`.

### Pull requests instead

`STUDIO_DIRECT_PUBLISH` is `true` by default. Start the stack with it set to `false` to hide publishing an edit and show **Open a pull request**:

```
STUDIO_DIRECT_PUBLISH=false node scripts/stack.mjs up
```

Then the change goes to your repo (`repo` in `module.json`) on a branch, the Studio stores nothing, and the merge releases it. This is the way to use with several people or a real environment, because every change is reviewed. Production refuses direct edits whatever the setting: it takes releases only.

Locally there is no GitHub, so the pull request is a commit on a branch in a clone under `stack/.generated/repos`. A real GitHub pull request has been tested only against a recorded exchange.

The Studio holds no team's component code, so a team component shows as its fallback. Use the website with `?preview=` to see the real one. There is no switch for `essential`: write it in the JSON tab.
