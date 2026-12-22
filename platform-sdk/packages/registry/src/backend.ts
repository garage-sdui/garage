import { ConditionalCheckFailedException, DynamoDBClient, CreateTableCommand, DescribeTableCommand, TransactionCanceledException, UpdateTimeToLiveCommand } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, QueryCommand, ScanCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Item = { pk: string; sk: string } & Record<string, unknown>;
export type Cond = { notExists: true } | { attr: string; equals: unknown };
export type Op = { put: Item; cond?: Cond } | { del: { pk: string; sk: string }; cond?: Cond };

/** The small storage the registry needs. Memory, a file and DynamoDB all do the same. */
export interface Backend {
  get(pk: string, sk: string): Promise<Item | undefined>;
  query(pk: string, prefix: string, options?: { reverse?: boolean; limit?: number }): Promise<Item[]>;
  /** Every item whose partition starts with the prefix and whose sort key is exactly `sk`. */
  scan(pkPrefix: string, sk: string): Promise<Item[]>;
  /** All the operations or none. A failed condition throws ConflictError. */
  write(ops: Op[]): Promise<void>;
  /** Every partition key that starts with the prefix. */
  partitions(prefix: string): Promise<string[]>;
}

export class ConflictError extends Error {
  constructor(message = 'Someone changed this first.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class MemoryBackend implements Backend {
  protected items = new Map<string, Item>();
  private key = (pk: string, sk: string) => `${pk}\u0000${sk}`;

  async get(pk: string, sk: string) {
    const item = this.items.get(this.key(pk, sk));
    return item ? structuredClone(item) : undefined;
  }
  async query(pk: string, prefix: string, options: { reverse?: boolean; limit?: number } = {}) {
    const found = [...this.items.values()].filter((i) => i.pk === pk && i.sk.startsWith(prefix)).sort((a, b) => a.sk.localeCompare(b.sk));
    if (options.reverse) found.reverse();
    return structuredClone(options.limit ? found.slice(0, options.limit) : found);
  }
  async scan(pkPrefix: string, sk: string) {
    return structuredClone([...this.items.values()].filter((i) => i.pk.startsWith(pkPrefix) && i.sk === sk));
  }
  async partitions(prefix: string) {
    return [...new Set([...this.items.values()].map((i) => i.pk).filter((pk) => pk.startsWith(prefix)))].sort();
  }
  async write(ops: Op[]) {
    const before = new Map(this.items);
    try {
      for (const op of ops) {
        if ('del' in op) {
          const there = this.items.get(this.key(op.del.pk, op.del.sk));
          if (op.cond && 'attr' in op.cond && there?.[op.cond.attr] !== op.cond.equals) throw new ConflictError();
          this.items.delete(this.key(op.del.pk, op.del.sk));
          continue;
        }
        const existing = this.items.get(this.key(op.put.pk, op.put.sk));
        if (op.cond && 'notExists' in op.cond && existing) throw new ConflictError();
        if (op.cond && 'attr' in op.cond && existing?.[op.cond.attr] !== op.cond.equals) throw new ConflictError();
        this.items.set(this.key(op.put.pk, op.put.sk), structuredClone(op.put));
      }
    } catch (error) {
      this.items = before;
      throw error;
    }
    await this.persist();
  }
  protected async persist() {}
}

/** Memory that is written to one JSON file after every change, for running without a database. */
export class FileBackend extends MemoryBackend {
  constructor(private file: string) {
    super();
    if (existsSync(file)) for (const item of JSON.parse(readFileSync(file, 'utf8')) as Item[]) this.items.set(`${item.pk}\u0000${item.sk}`, item);
  }
  protected override async persist() {
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify([...this.items.values()]));
    renameSync(temp, this.file);
  }
}

export interface DynamoOptions {
  table: string;
  endpoint?: string;
  region?: string;
  /** Wait this long for the database to answer before giving up. */
  waitMs?: number;
}

export class DynamoBackend implements Backend {
  private doc: DynamoDBDocumentClient;
  private raw: DynamoDBClient;
  constructor(private options: DynamoOptions) {
    this.raw = new DynamoDBClient({
      region: options.region ?? 'us-east-1',
      ...(options.endpoint && { endpoint: options.endpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }),
    });
    this.doc = DynamoDBDocumentClient.from(this.raw, { marshallOptions: { removeUndefinedValues: true } });
  }

  /** Items with an `expiresAt` (a preview space's) are removed by the database once it has passed. Already on, or not supported here: fine. */
  private async enableTimeToLive() {
    try {
      await this.raw.send(new UpdateTimeToLiveCommand({ TableName: this.options.table, TimeToLiveSpecification: { Enabled: true, AttributeName: 'expiresAt' } }));
    } catch {
      /* an expired item is never read either way */
    }
  }

  /** Waits for the database, then creates the table if it is not there. */
  async ready() {
    const until = Date.now() + (this.options.waitMs ?? 30_000);
    for (;;) {
      try {
        await this.raw.send(new DescribeTableCommand({ TableName: this.options.table }));
        await this.enableTimeToLive();
        return;
      } catch (error) {
        if ((error as { name?: string }).name === 'ResourceNotFoundException') {
          try {
            await this.raw.send(new CreateTableCommand({
              TableName: this.options.table,
              BillingMode: 'PAY_PER_REQUEST',
              AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }],
              KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
            }));
          } catch (createError) {
            if ((createError as { name?: string }).name !== 'ResourceInUseException') throw createError;
          }
          continue;
        }
        if (Date.now() > until) throw new Error(`DynamoDB did not answer: ${error instanceof Error ? error.message : String(error)}`);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }

  async get(pk: string, sk: string) {
    const out = await this.doc.send(new GetCommand({ TableName: this.options.table, Key: { pk, sk }, ConsistentRead: true }));
    return out.Item as Item | undefined;
  }
  async query(pk: string, prefix: string, options: { reverse?: boolean; limit?: number } = {}) {
    const out = await this.doc.send(new QueryCommand({
      TableName: this.options.table, ConsistentRead: true, ScanIndexForward: !options.reverse, ...(options.limit && { Limit: options.limit }),
      KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)', ExpressionAttributeValues: { ':pk': pk, ':p': prefix },
    }));
    return (out.Items ?? []) as Item[];
  }
  async scan(pkPrefix: string, sk: string) {
    const items: Item[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const out = await this.doc.send(new ScanCommand({ TableName: this.options.table, ConsistentRead: true, ExclusiveStartKey: start, FilterExpression: 'begins_with(pk, :p) AND sk = :s', ExpressionAttributeValues: { ':p': pkPrefix, ':s': sk } }));
      items.push(...((out.Items ?? []) as Item[]));
      start = out.LastEvaluatedKey;
    } while (start);
    return items;
  }
  async partitions(prefix: string) {
    return [...new Set((await this.scan(prefix, 'META')).map((i) => i.pk))].sort();
  }
  async write(ops: Op[]) {
    const items = ops.map((op) => {
      const cond = op.cond;
      if ('del' in op) {
        return {
          Delete: {
            TableName: this.options.table, Key: op.del,
            ...(cond && 'attr' in cond && { ConditionExpression: '#a = :v', ExpressionAttributeNames: { '#a': cond.attr }, ExpressionAttributeValues: { ':v': cond.equals } }),
          },
        };
      }
      return {
        Put: {
          TableName: this.options.table, Item: op.put,
          ...(cond && 'notExists' in cond && { ConditionExpression: 'attribute_not_exists(pk)' }),
          ...(cond && 'attr' in cond && { ConditionExpression: '#a = :v', ExpressionAttributeNames: { '#a': cond.attr }, ExpressionAttributeValues: { ':v': cond.equals } }),
        },
      };
    });
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: items }));
    } catch (error) {
      if (error instanceof TransactionCanceledException || error instanceof ConditionalCheckFailedException) throw new ConflictError();
      throw error;
    }
  }
  async remove(pk: string, sk: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.options.table, Key: { pk, sk } }));
  }
}
