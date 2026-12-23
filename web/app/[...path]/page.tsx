import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { clientContext, fetchScreen, screenOfPath } from '../../src/gateway';
import { ScreenClient } from '../../src/ScreenClient';
import { screenProblem } from '../../src/ScreenProblem';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function load(props: Props) {
  const id = screenOfPath((await props.params).path);
  if (!id) notFound();
  const query = Object.fromEntries(
    Object.entries(await props.searchParams).flatMap(([k, v]) => (typeof first(v) === 'string' && first(v)!.length <= 200 ? [[k, first(v)!]] : [])),
  );
  return { id, query };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const id = screenOfPath((await props.params).path);
  return { title: id ? id.split('.').map((s) => s[0]!.toUpperCase() + s.slice(1)).join(' · ') : 'Not found' };
}

export default async function Page(props: Props) {
  const { id, query } = await load(props);
  try {
    const [screen, ctx] = await Promise.all([fetchScreen(id, query), clientContext()]);
    return <ScreenClient initial={screen} locale={ctx.locale} timeZone={ctx.timeZone} preview={ctx.preview} mapTiles={process.env.MAP_TILES_URL} />;
  } catch (error) {
    return screenProblem(error, `/${(await props.params).path.join('/')}`);
  }
}
