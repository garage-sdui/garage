# Create a new layout, end to end

Two ways to make a screen: **from code** (a file in your team repo) or **in the Studio**. From code, a pull request is merged and that releases the screen. In the Studio you publish it yourself, or open a pull request if [the Studio is set to](studio.md). The website and the phone app draw it with no release of their own.

The example adds a **Service history** page to the upkeep team.

## Before you start

```
cd stack && node scripts/stack.mjs up
```

Open <http://127.0.0.1:5200> and sign in as Dana, and <http://127.0.0.1:5300> (the Studio) as Uma.

## Path A: from code

### 1. Generate the screen

In `domain-upkeep`:

```
npm install
npm run page:new -- upkeep.history --kind list --field serviceRequests --columns title,status --permission upkeep:read --nav History
```

| Kind | For | Needs |
| --- | --- | --- |
| `static` | A page of text | Nothing |
| `list` | A table with a "next" button | `--field`, `--columns` |
| `detail` | One record, by id | `--field`, `--columns` |
| `form` | A form that saves something | `--mutation`, `--input`, `--fields` |

It writes `screens/upkeep.history.json` and lists it, with its menu entry, in `module.json`.

### 2. Read the file

```json
{
  "id": "upkeep.history",
  "title": "History",
  "permission": "upkeep:read",
  "params": { "after": { "type": "text" } },
  "query": "query ($after: String) { serviceRequests(first: 20, after: $after) { rows { id title status } next } }",
  "layout": {
    "root": "page",
    "elements": {
      "page":  { "type": "Stack", "props": { "gap": "lg" }, "children": ["head", "table", "pager"] },
      "head":  { "type": "Heading", "props": { "text": "History" } },
      "table": { "type": "DataTable", "props": { "rows": { "$state": "/serviceRequests/rows" }, "columns": [ { "field": "title", "label": "Title" }, { "field": "status", "label": "Status" } ] } },
      "pager": { "type": "Pager", "props": { "next": { "$state": "/serviceRequests/next" } }, "visible": { "$state": "/serviceRequests/next" } }
    }
  }
}
```

- **`query`** asks the graph. Its answer is read by path: `/serviceRequests/...`.
- **`layout`** is a tree: `root` names the top element; each element has a `type`, `props` and `children`.
- **`{ "$state": "/path" }`** reads a value. The server fills it in before the app gets the screen. **`{ "$bindState": "/form/name" }`** is a field a person types into.
- **`permission`** is who may open it; `requires` hides one part; `flag` hides it until a flag is on; `essential` closes the page when that part cannot be shown.

### 3. Change it, then check

```
npm run check
```

It checks every prop against its component, every path against what the query returns, the query against your schema, the name against your namespace and the flags against `module.json`.

### 4. Look at it

```
npx garage preview --space history-page
```

Then open <http://127.0.0.1:5200/upkeep/history?preview=history-page>. Only people who use that address see it, and the space expires in seven days (`garage preview --close --space history-page` removes it now).

### 5. Release it

Open a pull request. Merging runs `garage publish --env dev` (the workflows are in the repo's `.github`; they have not been run here). On this computer:

```
npm run publish:local
```

It releases every screen: new and changed ones are live at once, unchanged ones stay as they are.

Then promote it: `npx garage diff --from dev --to staging`, `npx garage promote --from dev --to staging`. See [versions and rollout](versions-and-rollout.md).

## Path B: in the Studio

1. **New screen**: a title, a name (`upkeep.history`) and a module.
2. **Outline**: add, move and remove components; pick one to change its props.
3. **Data**: every path the query returns, with real values. Copy gives the binding.
4. **JSON**: the whole file, checked as you type against the live graph.
5. **Preview**: the app's own renderer, as Dana, Lee or Priya, at any app version. Buttons do not run.
6. Write a note and press **Publish as v2** (the next number). Copy the JSON into your repo too, or the next release from the repo puts the old page back.

## Which path?

| | Code | Studio |
| --- | --- | --- |
| Good for | New pages, forms and actions | Text, order and layout, and looking as someone else |
| Review | A pull request | None, unless the Studio is set to open pull requests |
| A new component | In the apps, from a contract: [how a team joins](joining.md) | Not here |

## When something is off

| You see | Because |
| --- | --- |
| "Not available right now" in a part | That team's data failed; the rest is fine |
| The whole page says it is not available | An `essential` part's data failed |
| "There is no screen" | The module is not in the app's profile, or a flag is off |
| "You can't open this page" | The person lacks the permission |
| `check` says a path is not in the query | Change the query or the path |
| A schema is refused because a screen would break | Add fields, never remove them |
