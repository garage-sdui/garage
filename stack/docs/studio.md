# The Studio

<http://127.0.0.1:5300>. Sign in as **Vera** (vehicles and drivers), **Uma** (upkeep) or **Sam** (everything). Dana can look but not change.

| Page | Does |
| --- | --- |
| Screens | Every screen by module: live version, rolling out, newest, last change |
| A screen | The editor |
| New screen | A title, a name and a module; ends in a pull request |
| Profiles | Which modules each app shows (platform team) |
| Graph | Every team's types and who owns them |
| Components | Every component with an example, when it first drew, and its fallback |

## The editor

- **Outline**: move, remove, add a component, change its props in a form made from its schema.
- **JSON**: the whole screen, checked as you type against the live graph.
- **Data**: every path the query returns, with its value.
- **Preview**: the app's renderer, with real data, as a chosen person and app version. It runs queries only, never a mutation.
- **Compare with another environment**, and line-by-line compare with any version.
- **Open a pull request**: the change goes to your repo (`repo` in `module.json`) on a branch. The Studio saves nothing. The merge releases it.
- **Publish, Roll out, Stop rollout, Roll back, Retire, Take down** act on versions that already exist, and each goes in the change log. Production takes releases only.

Locally there is no GitHub, so the pull request is a commit on a branch in a clone under `stack/.generated/repos`. A real GitHub pull request has been tested only against a recorded exchange.

The Studio holds no team's component code, so a team component shows as its fallback. Use the website with `?preview=` to see the real one. There is no switch for `essential`: write it in the JSON tab.
