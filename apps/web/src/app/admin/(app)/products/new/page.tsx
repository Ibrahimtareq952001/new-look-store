import type { Metadata } from 'next';
import { listProductTypes, listSizeSystems } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { copy } from '@/lib/admin/copy';
import { AddProduct } from './AddProduct';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.add.title} · لوحة التحكم` };

/** "منتج جديد" in two steps: ?step=2 is the data and sizes, anything else the photos. */
export default async function NewProductPage({ searchParams }: PageProps<'/admin/products/new'>) {
  await requireUser(); // every admin page checks the session itself (see the layout)
  const step = (await searchParams).step === '2' ? 2 : 1;
  const db = getDb();
  const [types, systems] = await Promise.all([listProductTypes(db), listSizeSystems(db)]);
  return (
    <AddProduct
      step={step}
      types={types}
      systems={systems.map(({ key, nameAr, values }) => ({ key, nameAr, values }))}
    />
  );
}
