import { DynamoBackend, FileBackend, MemoryBackend, type Backend } from './backend.js';

export * from './backend.js';
export * from './registry.js';
export * from './pick.js';
export * from './preview.js';

/** Chooses storage from the environment: DynamoDB, a local file, or memory. */
export async function backendFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<Backend> {
  if (env.REGISTRY === 'memory') return new MemoryBackend();
  if (env.DYNAMODB_TABLE) {
    const backend = new DynamoBackend({ table: env.DYNAMODB_TABLE, ...(env.DYNAMODB_ENDPOINT && { endpoint: env.DYNAMODB_ENDPOINT }), waitMs: Number(env.DYNAMODB_WAIT_SEC ?? 30) * 1000 });
    await backend.ready();
    return backend;
  }
  return new FileBackend(env.REGISTRY_FILE ?? '.data/registry.json');
}
