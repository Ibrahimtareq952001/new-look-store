import Link from 'next/link';
import type { MouseEventHandler, ReactNode } from 'react';
import { copy } from '@/lib/admin/copy';
import styles from './admin.module.css';

type Props = {
  title: string;
  sub?: string;
  /** A way out at the start of the header: "إلغاء" shows an ×, anything else an arrow. */
  back?: { href: string; label: string; onClick?: MouseEventHandler<HTMLAnchorElement> };
  /** A 56×56 button or link at the end of the header (search, …). */
  action?: ReactNode;
};

/**
 * The dark header of the frozen admin boards. Without `back` the sub-line (a greeting) sits
 * above the title, as on AdminProducts; with `back` it sits under it, as on AdminAddPhotos.
 */
export function AdminHeader({ title, sub, back, action }: Props) {
  const subLine = sub ? <span className={styles.headerSub}>{sub}</span> : null;
  return (
    <header className={back ? `${styles.header} ${styles.headerCompact}` : styles.header}>
      {back ? (
        <Link href={back.href} aria-label={back.label} className={styles.headerBack} onClick={back.onClick}>
          {back.label === copy.add.cancel ? <CloseIcon /> : <BackIcon />}
        </Link>
      ) : null}
      <div className={styles.headerText}>
        {back ? null : subLine}
        <h1 className={styles.headerTitle}>{title}</h1>
        {back ? subLine : null}
      </div>
      {action ? <div className={styles.headerAction}>{action}</div> : null}
    </header>
  );
}

const svg = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

function CloseIcon() {
  return (
    <svg {...svg}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/** Points right: "back" in a right-to-left screen. */
function BackIcon() {
  return (
    <svg {...svg}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
