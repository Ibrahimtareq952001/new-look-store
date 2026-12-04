import { requireUser } from '@/lib/auth/current';
import { BottomNav } from '@/components/admin/BottomNav';
import { ConfirmProvider } from '@/components/admin/ConfirmDialog';
import { ToastProvider } from '@/components/admin/Toast';
import styles from '@/components/admin/admin.module.css';

/** Every admin screen but the login: one session check, the bottom bar, toasts and confirms. */
export default async function AdminAppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <div className={styles.page}>
      <div className={styles.app}>
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
        <BottomNav />
      </div>
    </div>
  );
}
