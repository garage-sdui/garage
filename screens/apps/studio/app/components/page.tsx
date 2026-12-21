import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { components, type CoreType } from '@garage/screen-schema';
import { Gallery } from '../../src/Gallery';
import { registry, whoami } from '../../src/server';

export const metadata: Metadata = { title: 'Components' };
export const dynamic = 'force-dynamic';

export default async function Components() {
  if (!(await whoami())) redirect('/sign-in');
  const team = await registry<React.ComponentProps<typeof Gallery>['team']>('/components');
  const core = (Object.keys(components) as CoreType[]).map((type) => ({ type, description: components[type].description, since: components[type].since, example: components[type].example, container: Boolean((components[type] as { container?: boolean }).container), fallback: (components[type] as { fallback?: unknown }).fallback ?? null }));
  return <Gallery core={core} team={Array.isArray(team.data) ? team.data : []} />;
}
