import type { Metadata } from 'next';
import Link from 'next/link';
import { listAdminProducts } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { walkInsToday } from '@/lib/admin/walk-ins';
import { copy } from '@/lib/admin/copy';
import { AdminSearch } from '@/components/admin/AdminSearch';
import { ArrivalToast } from '@/components/admin/ArrivalToast';
import { ProductList } from '@/components/admin/ProductList';
import { WalkInButton } from '@/components/admin/WalkInButton';
import { PlusIcon } from '@/components/admin/icons';
import styles from '@/components/admin/admin.module.css';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.list.title} · لوحة التحكم` };

/** The daily screen: walk-ins, a new product, and every product's sizes, one tap each. */
export default async function AdminHome({ searchParams }: PageProps<'/admin'>) {
  const user = await requireUser();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = one(params.q)?.trim() ?? '';
  const [products, today] = await Promise.all([listAdminProducts(getDb(), q), walkInsToday()]);
  return (
    <>
      <AdminSearch title={copy.list.title} sub={copy.list.greeting(user.name)} q={q} />
      <main className={styles.main}>
        <div className={styles.tiles}>
          <WalkInButton today={today} />
          <Link href="/admin/products/new" className={styles.newProduct}>
            <PlusIcon />
            {copy.list.newProduct}
          </Link>
        </div>
        <p className={styles.hint}>{copy.list.sizeHint}</p>
        <ProductList products={products} searched={q !== ''} />
      </main>
      <ArrivalToast published={one(params.published)} saved={one(params.saved)} />
    </>
  );
}
