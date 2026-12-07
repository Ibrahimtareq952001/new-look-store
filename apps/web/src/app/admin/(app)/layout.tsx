import { requireUser } from '@/lib/auth/current';
import { BottomNav } from '@/components/admin/BottomNav';
import { ConfirmProvider } from '@/components/admin/ConfirmDialog';
import { ToastProvider } from '@/components/admin/Toast';
import styles from '@/components/admin/admin.module.css';

/**
 * Every admin screen but the login: the session check, the bottom bar, toasts and confirms.
 *
 * Every page.tsx under here must check the session itself too (requireUser / requireRole) before
 * it renders anything. Next renders a page beside its layout, not inside the layout's check: a page
 * with no check of its own is prerendered into the static shell and shipped to anyone whose
 * cookie gets past the proxy (admin-shell.spec.ts, "a made-up session cookie …").
 *
 * For the same reason every page.tsx here exports `instant = false`: nothing of it can show before
 * its check, so a navigation to it blocks. Next validates each page on its own, and an `instant`
 * on a layout covers only that layout (NLK-117; auth-coverage.test.ts checks both rules).
 */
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
