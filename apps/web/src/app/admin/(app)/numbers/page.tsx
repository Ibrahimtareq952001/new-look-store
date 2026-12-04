import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/current';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { copy } from '@/lib/admin/copy';
import styles from '@/components/admin/admin.module.css';

export const metadata: Metadata = { title: `${copy.numbers.title} · لوحة التحكم` };

// Placeholder until Task 9 builds the numbers screen.
export default async function AdminNumbers() {
  await requireUser();
  return (
    <>
      <AdminHeader title={copy.numbers.title} />
      <main className={styles.main} />
    </>
  );
}
