import type { Metadata } from 'next';
import '../globals.css';

// The whole admin is per-user and dynamic: let its routes block on the session check.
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
