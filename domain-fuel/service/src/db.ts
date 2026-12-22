import { ConditionalCheckFailedException, CreateTableCommand, DescribeTableCommand, DynamoDBClient, UpdateTimeToLiveCommand } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { FuelLog, Station } from './rules.js';

/**
 * This team's own DynamoDB (its own container, on the team's private network). One table:
 *   T#<business> / L#<id>           a fill-up
 *   T#<business>#DRAFT / <person>   a fill-up someone began and has not sent yet (expires: ttl)
 *   T#<business>#KEY / <key>        what a finished request answered, for idempotency (expires: ttl)
 *   STATIONS / <area>               the stations of an area, from OpenStreetMap, so it is asked once (expires: ttl)
 * One index, by-vehicle: T#<business> / <vehicle>, so one vehicle's fill-ups are read without the others.
 */
const TABLE = process.env.DYNAMO_TABLE ?? 'garage_fuel';
const raw = new DynamoDBClient({
  region: process.env.AWS_REGION ?? 'us-east-1',
  ...(process.env.DYNAMO_ENDPOINT && { endpoint: process.env.DYNAMO_ENDPOINT, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }),
});
const db = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });

const pk = (tenant: string) => `T#${tenant}`;
const text = (name: string) => ({ AttributeName: name, AttributeType: 'S' as const });
const inDays = (days: number) => Math.floor(Date.now() / 1000) + days * 86_400;
/** DynamoDB may keep an expired row for a while. It is treated as gone at once. */
const alive = (item: Record<string, unknown> | undefined) => (item && Number(item.ttl) > Date.now() / 1000 ? item : undefined);

const seed = (id: string, tenant: string, vehicleId: string, filledOn: string, odometer: number, gallons: number, pricePerGallon: number, stationName: string, loggedBy: string): FuelLog =>
  ({ id, tenant, vehicleId, stationName, filledOn, odometer, gallons, pricePerGallon, total: Math.round(gallons * pricePerGallon * 100) / 100, grade: 'regular', full: true, loggedBy });
/** Made-up fill-ups, so the pages have something to show. */
export const SEED: FuelLog[] = [
  seed('f1', 'northside', 'v1', '2026-11-21', 97_310, 19.4, 2.89, 'Shell', 'lee'),
  seed('f2', 'northside', 'v1', '2026-12-03', 97_648, 19.9, 2.95, 'Valero', 'lee'),
  seed('f3', 'northside', 'v1', '2026-12-14', 97_990, 20.3, 2.85, 'Shell', 'dana'),
  seed('f4', 'harbor', 'v4', '2026-12-09', 20_100, 11.2, 3.05, 'Exxon', 'priya'),
];

/** Makes the table, and puts in the made-up starting data when it is new. Safe to run on every start. */
export async function migrate(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { Table } = await raw.send(new DescribeTableCommand({ TableName: TABLE }));
      if (Table?.TableStatus === 'ACTIVE') break;
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === 'ResourceNotFoundException') {
        await raw.send(new CreateTableCommand({
          TableName: TABLE, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [text('pk'), text('sk'), text('vehicleId')],
          KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
          GlobalSecondaryIndexes: [{ IndexName: 'by-vehicle', KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'vehicleId', KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' } }],
        })).catch((e) => { if ((e as { name?: string }).name !== 'ResourceInUseException') throw e; });
        continue;
      }
      if (attempt >= 40) throw error;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await raw.send(new UpdateTimeToLiveCommand({ TableName: TABLE, TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true } })).catch((e) => {
    if (!/already enabled|TimeToLive is already/i.test((e as Error).message ?? '')) console.warn(JSON.stringify({ level: 'warn', message: 'could not turn on ttl', error: (e as Error).message }));
  });
  const any = await db.send(new ScanCommand({ TableName: TABLE, Limit: 1 }));
  if ((any.Count ?? 0) > 0) return;
  for (const log of SEED) await addLog(log);
}

/** Adds a fill-up; never over another one. */
export async function addLog(log: FuelLog): Promise<void> {
  await db.send(new PutCommand({ TableName: TABLE, Item: { pk: pk(log.tenant), sk: `L#${log.id}`, seq: Date.now(), ...log }, ConditionExpression: 'attribute_not_exists(pk)' }));
}

const strip = (item: Record<string, unknown>): FuelLog => { const { pk: _pk, sk: _sk, seq: _seq, ...rest } = item; return rest as unknown as FuelLog; };
async function readAll(what: Pick<QueryCommandInput, 'IndexName' | 'KeyConditionExpression' | 'ExpressionAttributeValues' | 'ConsistentRead'>): Promise<FuelLog[]> {
  const out: Record<string, unknown>[] = [];
  let key: Record<string, unknown> | undefined;
  do {
    const r = await db.send(new QueryCommand({ TableName: TABLE, ...what, ExclusiveStartKey: key }));
    out.push(...(r.Items ?? []));
    key = r.LastEvaluatedKey;
  } while (key);
  return newestFirst(out).map(strip);
}
export const newestFirst = <T extends Record<string, unknown>>(rows: T[]) => [...rows].sort((a, b) => String(b.filledOn).localeCompare(String(a.filledOn)) || Number(b.seq) - Number(a.seq));

export const logsOf = (tenant: string) => readAll({ KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)', ExpressionAttributeValues: { ':p': pk(tenant), ':s': 'L#' }, ConsistentRead: true });
/** An index follows the table by a moment: a fill-up saved just now can be missing from this once. */
export const logsOfVehicle = (tenant: string, vehicleId: string) => readAll({ IndexName: 'by-vehicle', KeyConditionExpression: 'pk = :p AND vehicleId = :v', ExpressionAttributeValues: { ':p': pk(tenant), ':v': vehicleId } });

// ---- a fill-up begun and not sent yet: one for each person, kept for two weeks ----
export async function saveDraft(tenant: string, sub: string, draft: Record<string, unknown>): Promise<void> {
  await db.send(new PutCommand({ TableName: TABLE, Item: { pk: `${pk(tenant)}#DRAFT`, sk: sub, draft, ttl: inDays(14) } }));
}
export async function readDraft(tenant: string, sub: string): Promise<Record<string, unknown> | undefined> {
  const r = await db.send(new GetCommand({ TableName: TABLE, Key: { pk: `${pk(tenant)}#DRAFT`, sk: sub }, ConsistentRead: true }));
  return alive(r.Item)?.draft as Record<string, unknown> | undefined;
}
export async function dropDraft(tenant: string, sub: string): Promise<void> {
  await db.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `${pk(tenant)}#DRAFT`, sk: sub } }));
}

// ---- stations, kept for a week, so a map that is opened again does not ask OpenStreetMap again ----
export async function keepStations(area: string, stations: Station[]): Promise<void> {
  await db.send(new PutCommand({ TableName: TABLE, Item: { pk: 'STATIONS', sk: area, stations, ttl: inDays(7) } }));
}
export async function keptStations(area: string): Promise<Station[] | undefined> {
  const r = await db.send(new GetCommand({ TableName: TABLE, Key: { pk: 'STATIONS', sk: area } }));
  return alive(r.Item)?.stations as Station[] | undefined;
}

// Idempotency: a key is claimed BEFORE the request runs (a conditional write), so two presses at once cannot both run.
// The claim holds the answer once the request has finished. Only what worked is kept; a refusal releases the claim.
export type Claim = 'claimed' | 'busy' | 'different' | { status: number; body: unknown };
export async function claimKey(tenant: string, key: string, hash: string): Promise<Claim> {
  const Key = { pk: `${pk(tenant)}#KEY`, sk: key };
  try {
    await db.send(new PutCommand({ TableName: TABLE, Item: { ...Key, hash, state: 'pending', ttl: inDays(1) }, ConditionExpression: 'attribute_not_exists(pk)' }));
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
  await db.send(new PutCommand({ TableName: TABLE, Item: { pk: `${pk(tenant)}#KEY`, sk: key, hash, state: 'done', status, body: JSON.stringify(body), ttl: inDays(1) } }));
}
export async function releaseKey(tenant: string, key: string): Promise<void> {
  await db.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `${pk(tenant)}#KEY`, sk: key } }));
}
