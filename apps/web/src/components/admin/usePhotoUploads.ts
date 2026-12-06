'use client';

import { useEffect, useState } from 'react';
import type { StyleStatus } from '@newlook/core/ai';

/** A photo on the add screen: uploading (with progress), done (stored), or failed (why). */
export type Photo = {
  key: string;
  status: 'uploading' | 'done' | 'failed';
  progress: number;
  id?: string;
  previewUrl?: string;
  error?: 'tooBig' | 'type' | 'failed';
  /** Its styling, the status to show (P6); unset until known. Shown, never saved in a draft. */
  styleStatus?: StyleStatus;
  /** The family kept the clean copy ("استخدم الأصلية"). */
  useOriginal?: boolean;
};

/** What the file pickers offer: iPhones send HEIC, sometimes with no type at all. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** The upload route's limits (Task 3): 15 MB a photo, 8 photos a colour. */
const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTOS = 8;
/** At most two uploads at once on a shop's mobile connection; the rest wait their turn. */
const PARALLEL = 2;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

type Stored = { id: string; previewUrl: string };

/** XHR rather than fetch, for the progress bar. Rejects with the reason the photo shows. */
function send(file: File, onProgress: (share: number) => void): Promise<Stored> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/admin/api/uploads');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status === 200) {
        const body = JSON.parse(xhr.responseText) as Stored;
        resolve({ id: body.id, previewUrl: body.previewUrl });
      } else reject(xhr.status === 415 ? 'type' : xhr.status === 413 ? 'tooBig' : 'failed');
    };
    xhr.onerror = () => reject('failed');
    // A save waits for uploads in flight, so a stalled one must end: after 5 minutes it fails
    // and shows its retry (15 MB at 1 Mbit/s takes about 2 minutes).
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.ontimeout = () => reject('failed');
    const form = new FormData();
    form.append('photo', file);
    xhr.send(form);
  });
}

let counter = 0;
const newKey = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;

/** The queue and the files live outside React; every change of the list is published to it. */
/** Hears each photo once it is stored; answering true takes it off the list (it moved elsewhere). */
type OnStored = (photo: Photo) => Promise<boolean> | boolean | void;

function createUploader(publish: (photos: Photo[]) => void, setLimitHit: (hit: boolean) => void) {
  let photos: Photo[] = [];
  let onStored: OnStored | undefined;
  const files = new Map<string, File>();
  let queue: string[] = [];
  let running = 0;
  let waiting: ((photos: Photo[]) => void)[] = [];

  const commit = (next: Photo[]) => {
    photos = next;
    publish(next);
    if (!next.some((p) => p.status === 'uploading')) {
      const done = waiting;
      waiting = [];
      for (const resolve of done) resolve(next);
    }
  };
  const patch = (key: string, p: Partial<Photo>) =>
    commit(photos.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const pump = () => {
    while (running < PARALLEL && queue.length > 0) {
      const key = queue.shift()!;
      const file = files.get(key);
      if (!file) continue;
      running += 1;
      send(file, (share) => patch(key, { progress: share }))
        .then(
          (done) => {
            files.delete(key);
            patch(key, { status: 'done', progress: 1, ...done });
            const photo = photos.find((p) => p.key === key);
            if (photo && onStored) {
              void Promise.resolve(onStored(photo)).then((moved) => {
                if (moved) api.remove(key);
              });
            }
          },
          (why: Photo['error']) => patch(key, { status: 'failed', error: why ?? 'failed' }),
        )
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  };

  const api = {
    listen(fn: OnStored | undefined) {
      onStored = fn;
    },
    /** The photos once none is uploading any more: a save waits for this, so none is left behind. */
    settled(): Promise<Photo[]> {
      if (!photos.some((p) => p.status === 'uploading')) return Promise.resolve(photos);
      return new Promise((resolve) => waiting.push(resolve));
    },
    add(picked: Iterable<File>) {
      const room = MAX_PHOTOS - photos.filter((p) => p.error !== 'tooBig').length;
      const list = [...picked];
      const added: Photo[] = [];
      let taken = 0;
      for (const file of list) {
        const key = newKey();
        if (file.size > MAX_BYTES) {
          added.push({ key, status: 'failed', progress: 0, error: 'tooBig' });
          continue;
        }
        if (taken >= room) continue;
        taken += 1;
        files.set(key, file);
        queue.push(key);
        added.push({ key, status: 'uploading', progress: 0 });
      }
      setLimitHit(list.filter((f) => f.size <= MAX_BYTES).length > room);
      commit([...photos, ...added]);
      pump();
    },
    retry(key: string) {
      if (!files.has(key)) return;
      patch(key, { status: 'uploading', progress: 0, error: undefined });
      queue.push(key);
      pump();
    },
    remove(key: string) {
      files.delete(key);
      queue = queue.filter((k) => k !== key);
      setLimitHit(false);
      commit(photos.filter((p) => p.key !== key));
    },
    move(key: string, to: number) {
      const from = photos.findIndex((p) => p.key === key);
      if (from < 0 || to < 0 || to >= photos.length || from === to) return;
      const next = [...photos];
      const [p] = next.splice(from, 1);
      next.splice(to, 0, p!);
      commit(next);
    },
    /** Photos back from a draft: only the stored ones can come back (the files are gone). */
    restore(saved: Photo[]) {
      commit(saved.filter((p) => p.status === 'done' && p.id && p.previewUrl));
    },
  };
  return api;
}

/**
 * Photos being uploaded. On the add screen it lives above both steps, so uploads keep going
 * while the family fills in step 2; `onStored` hears each photo as soon as it is stored.
 */
export function usePhotoUploads(onStored?: OnStored) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [limitHit, setLimitHit] = useState(false);
  const [uploader] = useState(() => createUploader(setPhotos, setLimitHit));
  useEffect(() => uploader.listen(onStored));
  return { photos, limitHit, ...uploader };
}
