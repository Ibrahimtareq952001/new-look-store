'use client';

import { useEffect, useState } from 'react';
import type { StyleStatus } from '@newlook/core/ai';
import { toPoll } from '@/lib/admin/styled';
import type { Photo } from './usePhotoUploads';

/** How often the add form asks while a photo is being cleaned (preflight A22). */
const POLL_MS = 2_000;

/**
 * The add form's photos with their styling (P6): asks /admin/api/uploads/status about each stored
 * upload until it has a final status, every 2 s while any is PENDING. A lost answer is asked again;
 * a refused one (no session) stops the asking, and the photos simply carry no tag.
 */
export function useUploadStyles(photos: Photo[]): Photo[] {
  const [known, setKnown] = useState<Record<string, StyleStatus | null>>({});
  const ids = photos.flatMap((p) => (p.status === 'done' && p.id ? [p.id] : []));
  const ask = toPoll(ids, known).join(',');

  useEffect(() => {
    if (!ask) return;
    const asked = ask.split(',');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const res = await fetch(`/admin/api/uploads/status?ids=${ask}`, { cache: 'no-store' });
        if (stopped) return;
        if (res.status >= 400 && res.status < 500) return; // no session, or ids it won't take: stop
        if (res.ok) {
          const answer = (await res.json()) as { id: string; styleStatus: StyleStatus }[];
          if (stopped) return;
          const got = new Map(answer.map((a) => [a.id, a.styleStatus]));
          // An upload left out is no longer the person's to ask about (a save consumed it).
          setKnown((k) => ({ ...k, ...Object.fromEntries(asked.map((id) => [id, got.get(id) ?? null])) }));
        }
      } catch {
        // Offline for a moment: ask again at the next tick.
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ask]);

  return photos.map((p) => {
    const s = p.id ? known[p.id] : undefined;
    return s ? { ...p, styleStatus: s } : p;
  });
}
