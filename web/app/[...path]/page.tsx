import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { clientContext, fetchScreen, GatewayError, screenOfPath } from '../../src/gateway';
import { ScreenClient } from '../../src/ScreenClient';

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

const Problem = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div role="alert" className="max-w-xl rounded-sm border-l-4 border-warning bg-warning-tint p-md">
    <p className="font-display text-lg">{title}</p>
    <p className="mt-1">{children}</p>
  </div>
);

export default async function Page(props: Props) {
  const { id, query } = await load(props);
  try {
    const [screen, ctx] = await Promise.all([fetchScreen(id, query), clientContext()]);
    return <ScreenClient initial={screen} locale={ctx.locale} timeZone={ctx.timeZone} preview={ctx.preview} />;
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    if (error.code === 'SIGN_IN_REQUIRED') redirect(`/sign-in?next=${encodeURIComponent(`/${(await props.params).path.join('/')}`)}`);
    if (error.code === 'NOT_FOUND') notFound();
    if (error.code === 'FORBIDDEN') return <Problem title="You can't open this page">Ask someone with access, such as a manager, if you need it.</Problem>;
    if (error.code === 'UPDATE_REQUIRED') return <Problem title="Update the app">This page needs a newer version of the app.</Problem>;
    if (error.code === 'BAD_PARAMS') return <Problem title="That link is not complete">{error.message}</Problem>;
    return <Problem title="This page could not be loaded">Try again in a moment. If it keeps happening, tell your platform team.</Problem>;
  }
}
