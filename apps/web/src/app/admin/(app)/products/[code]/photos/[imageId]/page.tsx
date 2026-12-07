import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getAdminProduct } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { copy } from '@/lib/admin/copy';
import { mediaUrl } from '@/lib/site/media';
import { BadImage } from './BadImage';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.styled.badTitle} · لوحة التحكم` };

/**
 * StateBadImage (P6): one photo whose colour moved when it was cleaned. Reached from the photo's
 * link on the edit screen; once the photo is anything else (kept, cleaned again), it is the edit screen.
 */
export default async function BadImagePage({ params }: PageProps<'/admin/products/[code]/photos/[imageId]'>) {
  await requireUser(); // every admin page checks the session itself (see the layout)
  const { code: raw, imageId } = await params;
  const code = decodeURIComponent(raw);
  const product = await getAdminProduct(getDb(), code);
  const colour = product?.variants.find((v) => v.images.some((i) => i.id === imageId));
  const image = colour?.images.find((i) => i.id === imageId);
  if (!product || !colour || !image) notFound();
  const edit = `/admin/products/${encodeURIComponent(code)}`;
  if (image.styleStatus !== 'COLOR_CHANGED' || image.useOriginal) redirect(edit);
  return (
    <BadImage
      edit={edit}
      name={product.nameAr}
      colour={colour.nameAr}
      imageId={image.id}
      // The clean copy. The site may still show an earlier styled copy (decision 2026-12-07, 35110ee).
      originalUrl={image.cleanKey ? mediaUrl(image.cleanKey) : ''}
      // The rejected copy is private: only through the admin route, which checks the session (Task 9b).
      rejectedUrl={
        image.rejectedKey
          ? `/admin/api/photos/rejected?${new URLSearchParams({ key: image.rejectedKey })}`
          : null
      }
    />
  );
}
