'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { copy } from '@/lib/admin/copy';
import styles from './admin.module.css';

export type NavTab = 'products' | 'add' | 'numbers' | 'settings';

const svg = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

// Icons from the frozen AdminProducts board.
const TABS: { tab: NavTab; href: string; label: string; icon: React.ReactNode }[] = [
  {
    tab: 'products',
    href: '/admin',
    label: copy.nav.products,
    icon: (
      <svg {...svg}>
        <path d="M14 6a2 2 0 1 0-4 0c0 1.1.9 2 2 2v1.5L3 15a1.5 1.5 0 0 0 .8 2.8h16.4A1.5 1.5 0 0 0 21 15l-9-5.5" />
      </svg>
    ),
  },
  {
    tab: 'add',
    href: '/admin/products/new',
    label: copy.nav.add,
    icon: (
      <svg {...svg}>
        <path d="M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2" />
        <circle cx="12" cy="13" r="3" />
      </svg>
    ),
  },
  {
    tab: 'numbers',
    href: '/admin/numbers',
    label: copy.nav.numbers,
    icon: (
      <svg {...svg}>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    ),
  },
  {
    tab: 'settings',
    href: '/admin/settings',
    label: copy.nav.settings,
    icon: (
      <svg {...svg}>
        <path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1" />
        <circle cx="14" cy="6" r="2" />
        <circle cx="8" cy="12" r="2" />
        <circle cx="17" cy="18" r="2" />
      </svg>
    ),
  },
];

/** Which tab a path belongs to. Product edits and new colours live under "products". */
export function tabFor(pathname: string): NavTab | null {
  if (pathname.startsWith('/admin/products/new')) return 'add';
  if (pathname.startsWith('/admin/numbers')) return 'numbers';
  if (pathname.startsWith('/admin/settings')) return 'settings';
  if (pathname === '/admin' || pathname.startsWith('/admin/products')) return 'products';
  return null;
}

/** The add flow is a full-screen task with its own way out ("إلغاء"), so it has no bar. */
export const hidesNav = (pathname: string) => pathname.startsWith('/admin/products/new');

/** The frozen bottom bar. `current` overrides the tab worked out from the address. */
export function BottomNav({ current }: { current?: NavTab }) {
  const pathname = usePathname();
  if (hidesNav(pathname)) return null;
  const active = current ?? tabFor(pathname);
  return (
    <nav aria-label={copy.nav.label} className={styles.nav}>
      {TABS.map(({ tab, href, label, icon }) => (
        <Link
          key={tab}
          href={href}
          className={styles.navLink}
          aria-current={tab === active ? 'page' : undefined}
        >
          {icon}
          {label}
        </Link>
      ))}
    </nav>
  );
}
