import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings, listSizeSystems, listUsers } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { LockIcon } from '@/components/admin/icons';
import { copy } from '@/lib/admin/copy';
import adminStyles from '@/components/admin/admin.module.css';
import { logoutAction } from '../../login/actions';
import { Accounts } from './Accounts';
import { ShopForm } from './ShopForm';
import styles from './settings.module.css';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.settings.title} · لوحة التحكم` };

/** "20" + 10 digits, as stored for wa.me, back to the way it is written in Egypt: 01xxxxxxxxx. */
const localNumber = (n: string) => (n.startsWith('20') ? `0${n.slice(2)}` : n);

/** "الإعدادات" (AdminSettings): the site's status, the shop's data, the accounts, sizes, logout. */
export default async function AdminSettings() {
  const me = await requireUser(); // every admin page checks the session itself (see the layout)
  const db = getDb();
  const [shop, accounts, systems] = await Promise.all([getSettings(db), listUsers(db), listSizeSystems(db)]);
  const owner = me.role === 'OWNER';
  // Opening the site is a deploy (SITE_PUBLIC plus a rebuild), so the button comes on launch day (Choice 11).
  const open = process.env.SITE_PUBLIC === 'true';
  return (
    <>
      <AdminHeader title={copy.settings.title} />
      <main className={styles.main}>
        <section className={open ? styles.statusOpen : styles.status}>
          {open ? (
            <p className={styles.statusTitle}>{copy.settings.siteOpen}</p>
          ) : (
            <>
              <p className={styles.statusTitle}>
                <LockIcon />
                {copy.settings.siteClosedTitle}
              </p>
              <p className={styles.statusBody}>{copy.settings.siteClosedBody}</p>
            </>
          )}
        </section>

        <ShopForm
          owner={owner}
          initial={{
            whatsapp: localNumber(shop.whatsappNumber),
            addressAr: shop.addressAr,
            addressEn: shop.addressEn,
            mapsUrl: shop.mapsUrl ?? '',
            open: shop.openingHours.daily.open,
            close: shop.openingHours.daily.close,
          }}
        />

        <section className={styles.section} aria-labelledby="accounts-title">
          <h2 id="accounts-title" className={styles.sectionTitle}>
            {copy.settings.accounts}
          </h2>
          <Accounts accounts={accounts} owner={owner} />
          <Link href="/admin/settings/sizes" className={styles.sizesLink}>
            {copy.settings.sizeSystems}
            <span className={styles.role}>{systems.map((s) => s.nameAr).join(' · ')}</span>
          </Link>
          <form action={logoutAction}>
            <button type="submit" className={`${adminStyles.button} ${styles.logout}`}>
              {copy.settings.logout}
            </button>
          </form>
        </section>
      </main>
    </>
  );
}
