/**
 * "Open now", worked out on the server in the shop's time zone (Africa/Cairo). The browser asks
 * here instead of reading its own clock, so a phone with the wrong time or old summer-time rules
 * (Egypt brought summer time back in 2023) still shows the truth.
 */
import { connection } from 'next/server';
import { openStatus } from '@newlook/core/shop';
import { shopInfo } from '@/lib/site/data';

export async function GET() {
  await connection();
  const shop = await shopInfo();
  return Response.json(openStatus(shop.openingHours, shop.timezone || 'Africa/Cairo', new Date()), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
