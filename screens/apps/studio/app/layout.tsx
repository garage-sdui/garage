import type { Metadata } from 'next';
import Link from 'next/link';
import { whoami } from '../src/server';
import { NavLinks } from '../src/NavLinks';
import 'leaflet/dist/leaflet.css';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Garage studio', template: '%s · Garage studio' } };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const who = await whoami();
  // Flags is another service's page, so it is a full address and is never the open one here.
  const links = [['/', 'Screens'], ['/new', 'New screen'], ['/profiles', 'Profiles'], ['/graph', 'Graph'], ['/components', 'Components'], ['http://127.0.0.1:5420', 'Flags']].map(([href, label]) => ({ href: href!, label: label! }));
  return (
    <html lang="en">
      <body className="font-sans">
        <header className="sticky top-0 z-10 bg-ink text-on-accent shadow-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-md px-md py-sm">
            <Link href="/" className="font-display text-xl">Garage studio</Link>
            {who ? (
              <form action="/api/auth/sign-out" method="post" className="flex items-center gap-sm text-sm">
                <span><strong>{who.name}</strong> <span className="opacity-80">· {who.ns === '*' ? 'platform team' : who.ns ? `${who.ns.replace(',', ' and ')} team` : 'viewer'}</span></span>
                <button className="min-h-11 rounded-full border border-on-accent/60 px-md">Sign out</button>
              </form>
            ) : null}
          </div>
          {who ? (
            <nav aria-label="Studio" className="mx-auto max-w-6xl overflow-x-auto px-md">
              <NavLinks items={links} />
            </nav>
          ) : null}
        </header>
        <main className="mx-auto max-w-6xl px-md py-lg">{children}</main>
      </body>
    </html>
  );
}
