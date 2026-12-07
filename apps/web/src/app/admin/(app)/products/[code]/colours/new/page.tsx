import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getAdminProduct } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { copy } from '@/lib/admin/copy';
import { AddColour } from '@/components/admin/AddColour';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.addColour.title} · لوحة التحكم` };

/** "لون جديد": reached from the toast after publishing, and from "+ لون جديد" on the edit screen. */
export default async function NewColourPage({ params }: PageProps<'/admin/products/[code]/colours/new'>) {
  await requireUser(); // every admin page checks the session itself (see the layout)
  const { code } = await params;
  const product = await getAdminProduct(getDb(), decodeURIComponent(code));
  if (!product) notFound();
  const from = product.systemValues.indexOf(product.rangeFrom);
  const to = product.systemValues.indexOf(product.rangeTo);
  return (
    <AddColour
      code={product.code}
      name={product.nameAr}
      existing={product.variants.map((v) => ({ id: v.id, nameAr: v.nameAr, hex: v.hex }))}
      sizes={from < 0 || to < from ? [] : product.systemValues.slice(from, to + 1)}
    />
  );
}
