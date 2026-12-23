import { z } from 'zod';
import { StateRef } from './state.js';

const Scalar = z.union([z.string().max(200), z.number(), z.boolean(), StateRef]);
export const ScreenIdSchema = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/, 'must be a screen id such as orders.detail');
export const ActionName = z.string().regex(/^[a-z][A-Za-z0-9]{0,40}$/);

/** What a press or a submit can do. The set is closed; a mutation is never named by the app. */
export const Action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('navigate'), params: z.strictObject({ screen: ScreenIdSchema, params: z.record(z.string(), Scalar).optional() }) }),
  z.strictObject({ action: z.literal('setParams'), params: z.strictObject({ params: z.record(z.string(), Scalar) }) }),
  z.strictObject({ action: z.literal('submit'), params: z.strictObject({ name: ActionName }) }),
  /** Puts the form back to its first values, once the next answer of this screen is here. Follow it with refresh. */
  z.strictObject({ action: z.literal('reset') }),
  z.strictObject({ action: z.literal('refresh'), params: z.strictObject({}).optional() }),
  z.strictObject({ action: z.literal('toast'), params: z.strictObject({ message: z.string().min(1).max(200), tone: z.enum(['info', 'success', 'warning', 'danger']).optional() }) }),
]);
export const ActionList = z.union([Action, z.array(Action).min(1).max(4)]);
export type Action = z.infer<typeof Action>;
export type ActionList = z.infer<typeof ActionList>;

/** What a stored action does on the server, after its mutation answers. */
export const StoredAction = z.strictObject({
  mutation: z.string().min(1).max(4000),
  permission: z.string().optional(),
  /**
   * A question put to the graph, as the person, before the mutation runs: for example "is this record one
   * of my business's?". When it comes back empty the action is refused. `variables` maps a variable of the
   * query to a field of the form.
   */
  check: z.strictObject({
    query: z.string().min(1).max(2000),
    variables: z.record(z.string(), z.string()),
    message: z.string().max(200).optional(),
  }).optional(),
  /** Only these fields of the form are sent, and empty ones are left out. Without it the whole form is sent. */
  pick: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,40}$/)).max(60).optional(),
  /** Fields sent as another kind of value than the box holds, such as a number kept as it was typed. */
  as: z.record(z.string(), z.enum(['text', 'number'])).optional(),
  /** Only actions marked offline wait for a signal on the phone. */
  offline: z.boolean().optional(),
  then: z.strictObject({
    navigate: z.strictObject({ screen: ScreenIdSchema, params: z.record(z.string(), z.union([z.string(), z.strictObject({ $result: z.string() })])).optional() }).optional(),
    refresh: z.boolean().optional(),
    message: z.string().max(200).optional(),
  }).optional(),
});
/** A named question a component may ask while the page is open, such as what is near a place on a map. It only reads. */
export const StoredLookup = z.strictObject({ query: z.string().min(1).max(4000), permission: z.string().optional() });
export type StoredLookup = z.infer<typeof StoredLookup>;
export type StoredAction = z.infer<typeof StoredAction>;
