import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/current';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { copy } from '@/lib/admin/copy';
import styles from '@/components/admin/admin.module.css';
import { logoutAction } from '../../login/actions';

export const metadata: Metadata = { title: `${copy.settings.title} · لوحة التحكم` };

// Placeholder until Task 8 builds the settings screen. Logging out lives here, as on the board.
export default async function AdminSettings() {
  await requireUser();
  return (
    <>
      <AdminHeader title={copy.settings.title} />
      <main className={styles.main}>
        <form action={logoutAction}>
          <button type="submit" className={styles.button}>
            {copy.settings.logout}
          </button>
        </form>
      </main>
    </>
  );
}
