import AjvModule from 'ajv/dist/2020.js';
import type { Express } from 'express';

/**
 * An OpenAPI file is the contract of a team's service. These helpers let the team's own tests hold the
 * service to it: every route the service has is in the file and every route in the file exists, and an
 * answer is checked against the schema the file promises for that status.
 */
export type OpenApi = { paths: Record<string, Record<string, { responses?: Record<string, { content?: Record<string, { schema: unknown }> }> }>>; components?: unknown };

type Check = ((data: unknown) => boolean) & { errors?: { instancePath: string; message?: string }[] | null };
// ajv is a CommonJS package: under NodeNext its class sits on `.default` when imported from an ES module.
const Ajv2020 = ((AjvModule as unknown as { default?: unknown }).default ?? AjvModule) as unknown as new (options: object) => { compile(schema: object): Check };

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/** `GET /orders/{id}` for every operation in the file. */
export const routesInContract = (doc: OpenApi): string[] =>
  Object.entries(doc.paths).flatMap(([path, ops]) => Object.keys(ops).filter((m) => METHODS.includes(m)).map((m) => `${m.toUpperCase()} ${path}`)).sort();

/** The same list, read from the Express app: `/orders/:id` is written `/orders/{id}`. */
export const routesInApp = (app: Express): string[] => {
  const stack = ((app as unknown as { router?: { stack?: { route?: { path: string; methods: Record<string, boolean> } }[] } }).router?.stack) ?? [];
  return stack.flatMap((layer) => (layer.route ? Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${layer.route!.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}')}`) : [])).sort();
};

/** What differs between the two lists, in words. Empty means the file and the service agree. */
export function compareRoutes(app: Express, doc: OpenApi): string[] {
  const inApp = new Set(routesInApp(app));
  const inDoc = new Set(routesInContract(doc));
  return [
    ...[...inApp].filter((r) => !inDoc.has(r)).map((r) => `${r} is in the service but not in the contract`),
    ...[...inDoc].filter((r) => !inApp.has(r)).map((r) => `${r} is in the contract but not in the service`),
  ];
}

/** Checks one answer against the contract. Returns what is wrong; empty means it fits. */
export function checkAnswer(doc: OpenApi, method: string, path: string, status: number, body: unknown): string[] {
  const schema = doc.paths[path]?.[method.toLowerCase()]?.responses?.[String(status)]?.content?.['application/json']?.schema;
  if (!schema) return [`${method.toUpperCase()} ${path} has no ${status} answer with a JSON body in the contract`];
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const validate = ajv.compile({ ...(schema as object), components: doc.components } as never);
  return validate(body) ? [] : (validate.errors ?? []).map((e) => `${method.toUpperCase()} ${path} ${status}: ${e.instancePath || 'the body'} ${e.message}`);
}
