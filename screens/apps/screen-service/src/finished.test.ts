import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryBackend, Registry } from '@garage/registry';
import { buildScreen, type Deps } from './build.js';

// The screen's own query, answered by a stand-in gateway, so what an app is sent can be read whole.
const ME = { by: 'Vera', namespace: 'vehicles' };
const who = { principal: { sub: 'u1', tenant: 'northside', role: 'staff', permissions: [] as string[], name: 'Uma', ns: '' }, token: 't', requestId: 'r1' };
const WEB = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', locale: 'en-US', timeZone: 'UTC', components: ['core.Stack.v1', 'core.Heading.v1', 'core.Stat.v1', 'core.DataList.v1', 'core.TextField.v1'] };

let answer: { data?: unknown; errors?: unknown[] } = {};
let gateway: Server;
let gatewayUrl = '';
beforeAll(async () => {
  gateway = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(answer));
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  gatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}/graphql`;
});
afterAll(() => new Promise((r) => gateway.close(r)));
beforeEach(() => { answer = {}; });

const screen = (essential = false) => ({
  id: 'vehicles.detail', title: 'Vehicle', params: { id: { type: 'id', required: true } },
  query: 'query ($id: ID!) { vehicle(id: $id) { name version odometer cost recalls { id title } } }',
  layout: {
    root: 'p',
    elements: {
      p: { type: 'Stack', props: {}, children: ['name', 'miles', 'recalls', 'form'] },
      name: { type: 'Heading', props: { text: { $state: '/vehicle/name' }, subtitle: { $state: '/me/name' } } },
      miles: { type: 'Stat', props: { label: 'Odometer', value: { $state: '/vehicle/odometer' }, format: 'distance' } },
      recalls: { type: 'DataList', props: { rows: { $state: '/vehicle/recalls' }, primary: 'title' }, ...(essential && { essential: true }) },
      form: { type: 'TextField', props: { name: 'note', label: 'Note', value: { $bindState: '/form/note' } } },
    },
    state: { form: { id: { $state: '/params/id' }, expectedVersion: { $state: '/vehicle/version' } } },
  },
});

async function open(file: ReturnType<typeof screen>, client = WEB) {
  const registry = new Registry(new MemoryBackend());
  await registry.putDoc('module', 'vehicles', { id: 'vehicles', owner: 'team-vehicles', screens: ['vehicles.detail'], nav: [], subgraph: 'vehicles', repo: 'acme/vehicles', screensDir: 'screens', flags: [] }, ME);
  await registry.putDoc('profile', 'garage-web', { app: 'garage-web', start: 'vehicles.detail', modules: [{ id: 'vehicles', enabled: true }] }, ME);
  await registry.release(file, ME);
  return buildScreen({ registry, flags: { forRequest: () => async () => false }, graphs: {}, gatewayUrl } as unknown as Deps, 'vehicles.detail', { id: 'v1' }, who, client);
}
const good = { vehicle: { name: 'F-150', version: 3, odometer: 42000, cost: 1, recalls: [{ id: 'r1', title: 'Brakes' }] } };
const failed = (code?: string, path: (string | number)[] | undefined = ['vehicle', 'recalls']) => ({ data: { vehicle: { ...good.vehicle, recalls: null } }, errors: [{ message: 'down', ...(path && { path }), ...(code && { extensions: { code } }) }] });

describe('what an app is sent', () => {
  it('has its values filled in and in words, and a form that is ready to send', async () => {
    answer = { data: good };
    const built = await open(screen());
    expect(built.layout.elements.name!.props).toEqual({ text: 'F-150', subtitle: 'Uma' });
    expect(built.layout.elements.miles!.props).toEqual({ label: 'Odometer', value: '42,000 mi' });
    expect(built.layout.state).toEqual({ form: { id: 'v1', expectedVersion: 3 } });
    expect(built.layout.elements.form!.props.value).toEqual({ $bindState: '/form/note' });
  });

  it('is written for the app\'s own locale', async () => {
    answer = { data: good };
    expect((await open(screen(), { ...WEB, locale: 'de-DE' })).layout.elements.miles!.props.value).toBe('42.000 mi');
  });

  it('still comes when a part could not be loaded, and says which part', async () => {
    answer = failed();
    const built = await open(screen());
    expect(built.layout.elements.recalls!.unavailable).toEqual({ rows: 'UNAVAILABLE' });
    expect(built.layout.elements.name!.props.text).toBe('F-150');
  });

  it('does not come at all when an essential part could not be loaded', async () => {
    answer = failed();
    await expect(open(screen(true))).rejects.toMatchObject({ extensions: { code: 'UNAVAILABLE' } });
    answer = { data: good };
    expect((await open(screen(true))).layout.elements.recalls!.props.rows).toEqual([{ id: 'r1', title: 'Brakes' }]);
  });

  it('says a person may not see it when that is why the essential part is missing', async () => {
    answer = failed('FORBIDDEN');
    await expect(open(screen(true))).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
  });

  it('does not come when an essential part is empty and the failure did not say where it was', async () => {
    answer = failed(undefined, null as never);
    await expect(open(screen(true))).rejects.toMatchObject({ extensions: { code: 'UNAVAILABLE' } });
    expect((await open(screen())).title).toBe('Vehicle');
  });
});
