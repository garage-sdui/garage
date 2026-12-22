import { ConditionalCheckFailedException, CreateTableCommand, DescribeTableCommand, DynamoDBClient, TransactionCanceledException, UpdateTableCommand, UpdateTimeToLiveCommand } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';

/**
 * This team's own DynamoDB (its own container, on the team's private network). One table:
 *   T#<business> / R#<id>               a service request
 *   T#<business>#KEY / <key>            what a finished request answered, for idempotency (expires: ttl)
 *   T#<business>#DAY / <yyyy-mm-dd>     how many bookings that day has (n), counted with each booking
 * One index, by-vehicle: T#<business> / <vehicle>, so one vehicle's requests are read without the others.
 */
export const MAX_PER_DAY = 3;
const TABLE = process.env.DYNAMO_TABLE ?? 'garage_upkeep';
const raw = new DynamoDBClient({
  region: process.env.AWS_REGION ?? 'us-east-1',
  ...(process.env.DYNAMO_ENDPOINT && { endpoint: process.env.DYNAMO_ENDPOINT, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }),
});
export const db = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });

export interface ServiceRequest { id: string; tenant: string; vehicleId: string; title: string; notes: string; status: 'requested' | 'scheduled' | 'done'; requestedOn: string; requestedBy: string; estimatedDays: number; preferredDay?: string; scheduledFor?: string }

const pk = (tenant: string) => `T#${tenant}`;
// Made of values every request already has, so the database fills it for the requests that were there before it.
const byVehicle = { IndexName: 'by-vehicle', KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' as const }, { AttributeName: 'vehicleId', KeyType: 'RANGE' as const }], Projection: { ProjectionType: 'ALL' as const } };
const text = (name: string) => ({ AttributeName: name, AttributeType: 'S' as const });

export const SEED: ServiceRequest[] = [
  { id: 'r1', tenant: 'northside', vehicleId: 'v1', title: 'Oil change', notes: '', status: 'done', requestedOn: '2026-11-03', requestedBy: 'lee', estimatedDays: 1 },
  { id: 'r2', tenant: 'northside', vehicleId: 'v2', title: 'Brake pads', notes: 'Squeaks when stopping', status: 'scheduled', requestedOn: '2026-12-02', requestedBy: 'dana', estimatedDays: 2 },
  { id: 'r3', tenant: 'harbor', vehicleId: 'v4', title: 'Tires', notes: '', status: 'requested', requestedOn: '2026-12-10', requestedBy: 'priya', estimatedDays: 1 },
];

/** Adds the index to a table made before it, and waits until it can be read. */
async function indexReady(): Promise<void> {
  for (;;) {
    const { Table } = await raw.send(new DescribeTableCommand({ TableName: TABLE }));
    const index = Table?.GlobalSecondaryIndexes?.find((i) => i.IndexName === byVehicle.IndexName);
    if (index?.IndexStatus === 'ACTIVE') return;
    // Another copy of this service may be adding it at the same moment: then only wait.
    if (!index) await raw.send(new UpdateTableCommand({ TableName: TABLE, AttributeDefinitions: [text('pk'), text('vehicleId')], GlobalSecondaryIndexUpdates: [{ Create: byVehicle }] })).catch((e) => { if ((e as { name?: string }).name !== 'ResourceInUseException') throw e; });
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Makes the table, and puts in the made-up starting data when it is new. Safe to run on every start. */
export async function migrate(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await raw.send(new DescribeTableCommand({ TableName: TABLE }));
      break;
    } catch (error) {
      if ((error as { name?: string }).name === 'ResourceNotFoundException') {
        await raw.send(new CreateTableCommand({ TableName: TABLE, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [text('pk'), text('sk'), text('vehicleId')], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }], GlobalSecondaryIndexes: [byVehicle] })).catch((e) => { if ((e as { name?: string }).name !== 'ResourceInUseException') throw e; });
        continue;
      }
      if (attempt >= 40) throw error;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await indexReady();
  // Idempotency keys are kept for a day. DynamoDB deletes them by their ttl once this is on (already on is fine).
  await raw.send(new UpdateTimeToLiveCommand({ TableName: TABLE, TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true } })).catch((e) => {
    if (!/already enabled|TimeToLive is already/i.test((e as Error).message ?? '')) console.warn(JSON.stringify({ level: 'warn', message: 'could not turn on ttl', error: (e as Error).message }));
  });
  const any = await db.send(new ScanCommand({ TableName: TABLE, Limit: 1 }));
  if ((any.Count ?? 0) > 0) return;
  let seq = Date.now() - SEED.length;
  for (const r of SEED) await addRequest(r, seq++);
}

const strip = (item: Record<string, unknown>): ServiceRequest => { const { pk: _pk, sk: _sk, seq: _seq, ...rest } = item; return rest as unknown as ServiceRequest; };

/**
 * Adds a request; never over another one. A booking also counts against its day, in the same transaction, so two
 * bookings at once cannot both take the last place.
 */
export async function addRequest(r: ServiceRequest, seq = Date.now()): Promise<'added' | 'day-full'> {
  const put = { TableName: TABLE, Item: { pk: pk(r.tenant), sk: `R#${r.id}`, seq, ...r }, ConditionExpression: 'attribute_not_exists(pk)' };
  if (!r.scheduledFor) {
    await db.send(new PutCommand(put));
    return 'added';
  }
  try {
    await db.send(new TransactWriteCommand({ TransactItems: [
      { Put: put },
      { Update: { TableName: TABLE, Key: { pk: `${pk(r.tenant)}#DAY`, sk: r.scheduledFor }, UpdateExpression: 'ADD n :one', ConditionExpression: 'attribute_not_exists(n) OR n < :max', ExpressionAttributeValues: { ':one': 1, ':max': MAX_PER_DAY } } },
    ] }));
    return 'added';
  } catch (error) {
    if (error instanceof TransactionCanceledException && error.CancellationReasons?.[1]?.Code === 'ConditionalCheckFailed') return 'day-full';
    throw error;
  }
}

type Read = Pick<QueryCommandInput, 'IndexName' | 'KeyConditionExpression' | 'ExpressionAttributeValues' | 'ConsistentRead'>;
async function readAll(what: Read) {
  const out: Record<string, unknown>[] = [];
  let key: Record<string, unknown> | undefined;
  do {
    const r = await db.send(new QueryCommand({ TableName: TABLE, ...what, ExclusiveStartKey: key }));
    out.push(...(r.Items ?? []));
    key = r.LastEvaluatedKey;
  } while (key);
  return out;
}
const allOf = (tenant: string) => readAll({ KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)', ExpressionAttributeValues: { ':p': pk(tenant), ':s': 'R#' }, ConsistentRead: true });
/** An index follows the table by a moment: a request made just now can be missing from this once. */
const ofVehicle = (tenant: string, vehicleId: string) => readAll({ IndexName: byVehicle.IndexName, KeyConditionExpression: 'pk = :p AND vehicleId = :v', ExpressionAttributeValues: { ':p': pk(tenant), ':v': vehicleId } });

/** Newest first, filtered and cut into pages. Used by both stores. */
export function pageOf(items: Record<string, unknown>[], o: { status: string; vehicleId: string; requestedBy?: string; first: number; after: number }) {
  const rows = [...items]
    .sort((a, b) => String(b.requestedOn).localeCompare(String(a.requestedOn)) || (b.seq as number) - (a.seq as number))
    .map(strip)
    .filter((r) => (!o.status || r.status === o.status) && (!o.vehicleId || r.vehicleId === o.vehicleId) && (!o.requestedBy || r.requestedBy === o.requestedBy));
  return { rows: rows.slice(o.after, o.after + o.first), next: o.after + o.first < rows.length ? String(o.after + o.first) : null };
}
export function countByStatus(items: Record<string, unknown>[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of [...items].sort((a, b) => (a.seq as number) - (b.seq as number))) counts.set(r.status as string, (counts.get(r.status as string) ?? 0) + 1);
  return [...counts].map(([label, count]) => ({ label, count }));
}

export async function listRequests(tenant: string, o: Parameters<typeof pageOf>[1]) {
  return pageOf(await (o.vehicleId ? ofVehicle(tenant, o.vehicleId) : allOf(tenant)), o);
}

/** How many bookings a business already has on one day. */
export async function bookedOn(tenant: string, day: string): Promise<number> {
  const r = await db.send(new GetCommand({ TableName: TABLE, Key: { pk: `${pk(tenant)}#DAY`, sk: day }, ConsistentRead: true }));
  return Number(r.Item?.n ?? 0);
}

export async function statsFor(tenant: string): Promise<{ label: string; count: number }[]> {
  return countByStatus(await allOf(tenant));
}

// Idempotency: a key is claimed BEFORE the request runs (a conditional write), so two presses at once cannot both run.
// The claim holds the answer once the request has finished. Only what worked is kept; a refusal releases the claim.
export type Claim = 'claimed' | 'busy' | 'different' | { status: number; body: unknown };
export async function claimKey(tenant: string, key: string, hash: string): Promise<Claim> {
  const Key = { pk: `${pk(tenant)}#KEY`, sk: key };
  try {
    await db.send(new PutCommand({ TableName: TABLE, Item: { ...Key, hash, state: 'pending', ttl: Math.floor(Date.now() / 1000) + 86_400 }, ConditionExpression: 'attribute_not_exists(pk)' }));
    return 'claimed';
  } catch (error) {
    if (!(error instanceof ConditionalCheckFailedException)) throw error;
  }
  const r = await db.send(new GetCommand({ TableName: TABLE, Key, ConsistentRead: true }));
  if (!r.Item) return 'busy';
  if (r.Item.hash !== hash) return 'different';
  return r.Item.state === 'done' ? { status: r.Item.status as number, body: JSON.parse(r.Item.body as string) } : 'busy';
}
export async function finishKey(tenant: string, key: string, hash: string, status: number, body: unknown): Promise<void> {
  await db.send(new PutCommand({ TableName: TABLE, Item: { pk: `${pk(tenant)}#KEY`, sk: key, hash, state: 'done', status, body: JSON.stringify(body), ttl: Math.floor(Date.now() / 1000) + 86_400 } }));
}
export async function releaseKey(tenant: string, key: string): Promise<void> {
  await db.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `${pk(tenant)}#KEY`, sk: key } }));
}
