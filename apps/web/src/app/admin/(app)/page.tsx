import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/current';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { copy } from '@/lib/admin/copy';
import styles from '@/components/admin/admin.module.css';

export const metadata: Metadata = { title: `${copy.list.title} · لوحة التحكم` };

// Placeholder until Task 5 builds the products screen.
export default async function AdminHome() {
  const user = await requireUser();
  return (
    <>
      <AdminHeader title={copy.list.title} sub={copy.list.greeting(user.name)} />
      <main className={styles.main} />
    </>
  );
}
