'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** The menu, with the open page marked. A page that is not in the menu (a record's detail) marks its section's first entry. */
export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  const section = (href: string) => href.split('/')[1];
  const exact = items.find((i) => i.href === path);
  const current = exact ?? items.find((i) => section(i.href) === section(path));
  return (
    <ul className="flex gap-xs whitespace-nowrap py-1">
      {items.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            aria-current={item === current ? (exact ? 'page' : 'true') : undefined}
            className="inline-flex min-h-11 items-center rounded-full px-md hover:underline aria-[current]:bg-surface aria-[current]:font-semibold aria-[current]:text-accent-strong"
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
