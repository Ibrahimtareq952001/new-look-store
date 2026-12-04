'use client';

import Form from 'next/form';
import { useState } from 'react';
import { copy } from '@/lib/admin/copy';
import { AdminHeader } from './AdminHeader';
import { SearchIcon } from './icons';
import styles from './admin.module.css';

/** The products header with its search button; the box searches as /admin?q=… */
export function AdminSearch({ title, sub, q }: { title: string; sub?: string; q: string }) {
  const [open, setOpen] = useState(q !== '');
  return (
    <>
      <AdminHeader
        title={title}
        sub={sub}
        action={
          <button
            type="button"
            aria-label={copy.list.search}
            aria-expanded={open}
            aria-controls="admin-search"
            onClick={() => setOpen((o) => !o)}
          >
            <SearchIcon />
          </button>
        }
      />
      {open ? (
        <Form action="/admin" role="search" id="admin-search" className={styles.search}>
          <input
            type="search"
            name="q"
            defaultValue={q}
            className={styles.searchInput}
            aria-label={copy.list.searchPlaceholder}
            placeholder={copy.list.searchPlaceholder}
            autoFocus={q === ''}
            enterKeyHint="search"
          />
        </Form>
      ) : null}
    </>
  );
}
