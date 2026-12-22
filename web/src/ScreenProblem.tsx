import { notFound, redirect } from 'next/navigation';
import { GatewayError } from './gateway';

const Problem = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div role="alert" className="max-w-xl rounded-sm border-l-4 border-warning bg-warning-tint p-md">
    <p className="font-display text-lg">{title}</p>
    <p className="mt-1">{children}</p>
  </div>
);

/** What a page shows when the gateway refused it. Server-driven pages and native pages say the same things. */
export function screenProblem(error: unknown, path: string) {
  if (!(error instanceof GatewayError)) throw error;
  if (error.code === 'SIGN_IN_REQUIRED') redirect(`/sign-in?next=${encodeURIComponent(path)}`);
  if (error.code === 'NOT_FOUND') notFound();
  if (error.code === 'FORBIDDEN') return <Problem title="You can't open this page">Ask someone with access, such as a manager, if you need it.</Problem>;
  if (error.code === 'UPDATE_REQUIRED') return <Problem title="Update the app">This page needs a newer version of the app.</Problem>;
  if (error.code === 'BAD_PARAMS') return <Problem title="That link is not complete">{error.message}</Problem>;
  return <Problem title="This page could not be loaded">Try again in a moment. If it keeps happening, tell your platform team.</Problem>;
}
