import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/current';
import { logoutAction } from './login/actions';

export const metadata: Metadata = {
  title: 'المنتجات · لوحة التحكم',
  robots: { index: false, follow: false },
};

// Placeholder until P5 builds the products screen.
export default async function AdminHome() {
  const user = await requireUser();
  return (
    <main style={{ padding: 24 }}>
      <h1>المنتجات</h1>
      <p>أهلًا {user.name}</p>
      <form action={logoutAction}>
        <button type="submit">خروج</button>
      </form>
    </main>
  );
}
