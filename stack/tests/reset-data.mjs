// The team databases keep their data between runs, so the tests clean up what they added before they start.
// Each team's DynamoDB Local is on 127.0.0.1 (vehicles 5520, upkeep 5620). The made-up starting data
// (vehicles v1 to v5, requests r1 to r3 and w1 to w7) is never touched.
const call = async (port, op, body) => {
  const r = await fetch(`http://127.0.0.1:${port}/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': `DynamoDB_20120810.${op}`, authorization: 'AWS4-HMAC-SHA256 Credential=local/20260101/us-east-1/dynamodb/aws4_request, SignedHeaders=host, Signature=local' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${op} answered ${r.status}`);
  return r.json();
};

async function clean(port, table, keep) {
  const items = [];
  let start;
  do {
    const page = await call(port, 'Scan', { TableName: table, ConsistentRead: true, ...(start && { ExclusiveStartKey: start }) });
    items.push(...page.Items);
    start = page.LastEvaluatedKey;
  } while (start);
  let removed = 0;
  for (const item of items) {
    const pk = item.pk.S, sk = item.sk.S;
    const seed = keep(pk, sk, item);
    if (seed) {
      // The plans of the workshop go, so a request that was in one waits again.
      if (item.plannedWeek) {
        const { plannedWeek: _gone, ...rest } = item;
        await call(port, 'PutItem', { TableName: table, Item: { ...rest, status: { S: 'requested' } } });
      }
      continue;
    }
    await call(port, 'DeleteItem', { TableName: table, Key: { pk: item.pk, sk: item.sk } });
    removed += 1;
  }
  return removed;
}

export async function resetTestData() {
  const seedVehicle = new Set(['v1', 'v2', 'v3', 'v4', 'v5']);
  const seedVins = new Set(['1FTFW1ET5DFC10312', '5YJSA1E26HF000337', '1HGCM82633A004352', '1FTFW1ET5DFC10399', '5YJSA1E26HF000338']);
  const seedRequests = new Set(['r1', 'r2', 'r3', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']);
  const jobs = [
    ['vehicles', 5520, 'garage_vehicles', (pk, sk, i) => (sk.startsWith('V#') && seedVehicle.has(sk.slice(2))) || sk.startsWith('D#') || (sk.startsWith('VIN#') && seedVins.has(sk.slice(4)) && ['v1', 'v2', 'v3', 'v4', 'v5'].includes(i.vehicleId?.S))],
    ['upkeep', 5620, 'garage_upkeep', (pk, sk) => sk.startsWith('R#') && seedRequests.has(sk.slice(2))],
  ];
  for (const [name, port, table, keep] of jobs) {
    try {
      await clean(port, table, keep);
    } catch (error) {
      console.warn(`Could not clean the ${name} database (${error.message}). Tests that add data may fail on a second run; npm run docker:reset starts fresh.`);
    }
  }
}
