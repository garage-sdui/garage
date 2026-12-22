/**
 * The platform's own tests run on a made-up module called `sample`: a list, a detail page and a form, with
 * one flag and one team component. No test names a real business, so the platform builds and passes
 * with no team repo next to it, and `npm run no-business` can say so about the tests too.
 */
export const SAMPLE_PERSON = { by: 'Sam Sample', namespace: 'sample' };

export const SAMPLE_MODULE = {
  id: 'sample',
  owner: 'team-sample',
  screens: ['sample.list', 'sample.detail', 'sample.form'],
  nav: [{ label: 'Samples', screen: 'sample.list', permission: 'sample:read' }],
  subgraph: 'sample',
  repo: 'acme/samples',
  flags: ['sample-new-footer'],
};

/** A subgraph schema for the module: items, one list and one lookup. */
export const SAMPLE_SDL = `extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key"])
type Item @key(fields: "id") { id: ID! name: String! status: String! notes: [Note!] }
type Note { id: ID! text: String! }
type ItemPage { rows: [Item!]! next: String }
type Query { items(first: Int!, after: String): ItemPage! item(id: ID!): Item }
type Mutation { renameItem(input: RenameInput!): RenameResult! }
input RenameInput { id: ID! name: String! }
type Problem { field: String! message: String! }
type RenameResult { item: Item problems: [Problem!]! }
`;

type Layout = { root: string; elements: Record<string, { type: string; props: Record<string, unknown>; children?: string[]; [key: string]: unknown }> };

/** A screen file. Pass what to change: `sampleScreen({ id: 'sample.other', title: 'Other' })`. */
export function sampleScreen(over: Record<string, unknown> = {}, text = 'Hello'): Record<string, unknown> & { id: string; title: string; layout: Layout } {
  return {
    id: 'sample.help',
    title: 'Help',
    layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } },
    ...over,
  } as never;
}

/** A detail screen that reads one item through its own query. */
export const sampleDetail = (over: Record<string, unknown> = {}) =>
  sampleScreen({
    id: 'sample.detail',
    title: 'Item',
    permission: 'sample:read',
    params: { id: { type: 'id', required: true } },
    query: 'query ($id: ID!) { item(id: $id) { id name status notes { id text } } }',
    layout: {
      root: 'page',
      elements: {
        page: { type: 'Stack', props: { gap: 'md' }, children: ['head', 'status'] },
        head: { type: 'Heading', props: { text: { $state: '/item/name' } } },
        status: { type: 'Text', props: { text: { $state: '/item/status' } } },
      },
    },
    ...over,
  });
