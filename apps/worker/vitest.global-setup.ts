import { ensureTestBuckets } from '@newlook/db/test-utils';

export default async function setup(): Promise<void> {
  await ensureTestBuckets();
}
