import { parse } from 'graphql';

export const sdl = /* GraphQL */ `
  extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@shareable"])

  scalar JSON

  type Query {
    "A screen, filled in for this person: every value is in the layout, ready to draw."
    screen(id: ID!, params: JSON, ctx: ClientContext!): Screen!
    "The menu for this app and this person, and the screen to start on."
    navigation(ctx: ClientContext!): Navigation!
    me: Me!
    "Asks one of a published screen's named questions, as the signed-in person. It only reads."
    lookup(input: LookupInput!, ctx: ClientContext!): LookupResult!
  }

  type Mutation {
    "Runs one of a published screen's actions, as the signed-in person."
    runAction(input: RunActionInput!, ctx: ClientContext!): ActionResult!
    "A screen tells the screen service that something on it could not be drawn. The report is logged with the team that owns the screen."
    reportClientError(input: ClientErrorInput!, ctx: ClientContext!): Boolean!
  }

  input ClientErrorInput {
    screen: String!
    element: String
    message: String!
  }

  "What the app says about itself. The business comes from the token, never from here."
  input ClientContext {
    app: String!
    platform: String!
    rendererVersion: String!
    appVersion: String
    locale: String
    timeZone: String
    "A preview space (pr-123): screens published to it are shown instead of the live ones, for this request only. Ignored in production."
    preview: String
    "Every component this app contains, by full id (core.Card.v1, vehicles.VinCard.v1). A screen sends a fallback for any it lacks. An app that sends no list has the core components only."
    components: [String!]
  }

  type Screen {
    id: ID!
    version: Int!
    variant: String
    title: String
    params: JSON!
    "A json-render style spec: root and elements, with their values in words, and the starting values of a form."
    layout: JSON!
    "What could not be loaded, for people building screens. An element that needed it says so itself."
    problems: [DataProblem!]!
    maxAgeSec: Int!
    "How this answer was made: hash, renderer needed, rollout, time taken. For people building screens."
    info: JSON!
  }

  type DataProblem {
    path: String!
    reason: String!
  }

  type Navigation {
    start: ID!
    items: [NavItem!]!
  }
  type NavItem {
    label: String!
    screen: ID!
  }

  type Me {
    sub: ID!
    name: String!
    tenant: String!
    business: String
    role: String!
    permissions: [String!]!
  }

  input LookupInput {
    screen: ID!
    variant: String
    version: Int!
    lookup: String!
    input: JSON
  }
  type LookupResult {
    data: JSON!
  }

  input RunActionInput {
    screen: ID!
    variant: String
    version: Int!
    action: String!
    input: JSON
    key: ID!
  }
  type ActionResult {
    ok: Boolean!
    message: String
    fieldProblems: [FieldProblem!]!
    navigate: NavTarget
    refresh: Boolean!
  }
  type FieldProblem {
    field: String!
    message: String!
  }
  type NavTarget {
    screen: ID!
    params: JSON
  }
`;

export const typeDefs = parse(sdl);
