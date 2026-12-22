import { z } from 'zod';
import type { ComponentId, Contract, JsonSchemaObject } from '@garage/contracts';
import { components } from './components.js';

/**
 * The core components as contracts, made from the Zod definitions that the checker and both renderers use.
 * `pnpm contracts:gen` writes them to platform-sdk/contracts/core; a test fails when the files fall behind.
 */
export function coreContracts(): Contract[] {
  return Object.entries(components).map(([name, def]) => {
    const { $schema: _drop, ...props } = z.toJSONSchema(def.props, { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
    void _drop;
    return {
      id: `core.${name}.v1` as ComponentId,
      description: def.description,
      since: def.since,
      ...(def.container && { container: true as const }),
      props: props as JsonSchemaObject,
      ...(def.propsSince && { propsSince: def.propsSince }),
      example: def.example,
      ...(def.fallback && { fallback: def.fallback }),
    };
  });
}
