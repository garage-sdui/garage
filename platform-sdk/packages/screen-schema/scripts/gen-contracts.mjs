// Writes platform-sdk/contracts/core/<Name>.v1.json from the Zod definitions in src/components.ts. Run it after
// changing a core component: `pnpm contracts:gen`. A test fails when the files and the definitions differ.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { coreContracts } from '../dist/core-contracts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'contracts', 'core');
mkdirSync(root, { recursive: true });
for (const c of coreContracts(z)) writeFileSync(join(root, `${c.id.split('.')[1]}.v1.json`), `${JSON.stringify(c, null, 2)}\n`);
console.log('core contracts written');
