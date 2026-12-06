'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { copy } from '@/lib/admin/copy';
import { useToast } from './Toast';

/**
 * After the add screen: "اتنشر على الموقع ✓" with a way to add the next colour, or "اتحفظ ✓".
 * The code comes from the URL (?published= / ?saved=), so only a product code is accepted.
 */
export function ArrivalToast({ published, saved }: { published?: string; saved?: string }) {
  const toast = useToast();
  const router = useRouter();
  const shown = useRef('');
  useEffect(() => {
    const code = published ?? saved;
    // Keyed by kind too: "اتنشر" then "اتحفظ" for the same code are two toasts. The /admin route
    // stays mounted (hidden) while the add-colour screen is open, so this ref survives the trip.
    const key = `${published ? 'published' : 'saved'}:${code}`;
    if (!code || !/^NL-\d{4,}$/.test(code) || shown.current === key) return;
    shown.current = key;
    if (published) {
      toast(
        copy.toast.published,
        {
          label: copy.toast.addAnotherColour,
          onClick: () => router.push(`/admin/products/${code}/colours/new`),
        },
        8000,
      );
    } else toast(copy.toast.saved);
  }, [published, saved, toast, router]);
  return null;
}
