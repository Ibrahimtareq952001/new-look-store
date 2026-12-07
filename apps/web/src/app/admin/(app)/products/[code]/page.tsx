import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getAdminProduct, listProductTypes, listSizeSystems } from '@newlook/db/admin';
import { isWorkerAlive } from '@/lib/admin/ai';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { copy } from '@/lib/admin/copy';
import { mediaUrl } from '@/lib/site/media';
import { EditProduct } from './EditProduct';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.edit.title} · لوحة التحكم` };

/** "تعديل المنتج": its colours and photos, then the product form, shown or hidden. */
export default async function EditProductPage({ params }: PageProps<'/admin/products/[code]'>) {
  await requireUser(); // every admin page checks the session itself (see the layout)
  const { code } = await params;
  const db = getDb();
  // A photo still cleaning shows FAILED at once when the worker is down (decision 2026-12-07); the
  // heartbeat is read only while one is.
  const product = await getAdminProduct(db, decodeURIComponent(code), isWorkerAlive);
  if (!product) notFound();
  const [types, systems] = await Promise.all([listProductTypes(db), listSizeSystems(db)]);
  const { variants, ...rest } = product;
  return (
    <EditProduct
      product={{
        ...rest,
        staleColours: variants.filter((v) => v.stale).map((v) => v.id),
        colours: variants.map((v) => ({
          id: v.id,
          nameAr: v.nameAr,
          nameEn: v.nameEn,
          hex: v.hex,
          images: v.images.map((i) => ({
            id: i.id,
            previewUrl: i.publicKey ? mediaUrl(i.publicKey) : '',
            styleStatus: i.styleStatus,
            useOriginal: i.useOriginal,
          })),
        })),
      }}
      types={types}
      systems={systems.map(({ key, nameAr, values }) => ({ key, nameAr, values }))}
    />
  );
}
