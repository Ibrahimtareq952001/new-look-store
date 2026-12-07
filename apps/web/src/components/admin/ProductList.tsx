import Link from 'next/link';
import type { AdminProductRow } from '@newlook/db/admin';
import { copy } from '@/lib/admin/copy';
import { mediaUrl } from '@/lib/site/media';
import { SizeButton } from './SizeButton';
import { EditIcon } from './icons';
import styles from './admin.module.css';

/** The translation's word on the card: none when it is complete (MISSING wins over STALE in the status). */
const TRANSLATION_TAG: Record<AdminProductRow['translationStatus'], string[]> = {
  COMPLETE: [],
  MISSING: [copy.list.translationMissing],
  STALE: [copy.list.translationStale],
};

const meta = (p: AdminProductRow) =>
  [
    p.code,
    p.typeNameAr,
    p.isVisible ? copy.list.visible : copy.list.hidden,
    ...TRANSLATION_TAG[p.translationStatus],
  ].join(' · ');

/** The product cards: each colour with one button per size. */
export function ProductList({ products, searched }: { products: AdminProductRow[]; searched: boolean }) {
  if (products.length === 0) {
    return <p className={styles.empty}>{searched ? copy.list.noResults : copy.list.empty}</p>;
  }
  return (
    <div className={styles.list}>
      {products.map((p) => (
        <article key={p.code} className={styles.product} aria-labelledby={`product-${p.code}`}>
          <div className={styles.productHead}>
            {p.coverKey ? (
              // eslint-disable-next-line @next/next/no-img-element -- a 64px thumbnail from our own storage
              <img className={styles.thumb} src={mediaUrl(p.coverKey)} alt="" loading="lazy" />
            ) : (
              <span className={styles.thumb} aria-hidden="true" />
            )}
            <div className={styles.productText}>
              <h2 id={`product-${p.code}`} className={styles.productName}>
                {p.nameAr}
              </h2>
              <span className={styles.productMeta}>{meta(p)}</span>
            </div>
            <Link href={`/admin/products/${p.code}`} className={styles.editLink} aria-label={copy.list.edit}>
              <EditIcon />
            </Link>
          </div>
          {p.variants.map((v) => (
            <div key={v.id} className={styles.colour}>
              <div className={styles.colourName}>
                <span className={styles.swatch} style={{ background: v.hex }} aria-hidden="true" />
                {v.nameAr}
              </div>
              <div className={styles.sizes} role="group" aria-label={`${p.nameAr} · ${v.nameAr}`}>
                {v.sizes.map((s) => (
                  <SizeButton key={s.size} variantId={v.id} size={s.size} available={s.available} />
                ))}
              </div>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
