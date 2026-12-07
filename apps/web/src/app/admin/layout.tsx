import type { Metadata } from 'next';
import '../globals.css';

// The whole admin is per-user and dynamic: let it block on the session check. This covers this
// layout only; each page under (app) says it again (see (app)/layout.tsx).
export const instant = false;

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  icons: { icon: '/brand/newlook-icon.svg' },
};

// The admin is Arabic only (design §8).
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
