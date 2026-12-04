/** The site's database reads, cached and tagged so the admin (P5) can refresh them. */
import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { yearsOfExpertise, type CatalogQuery } from '@newlook/core';
import { getDb } from '@newlook/db';
import {
  completeTheLook,
  getListedProduct,
  getShopInfo,
  listCatalog,
  listedCodes,
  newArrivals,
  productTypes,
  type ProductDetail,
} from '@newlook/db/catalog';
import { TAGS } from './cache-tags';

export async function shopInfo() {
  'use cache';
  cacheTag(TAGS.settings);
  cacheLife('hours');
  return getShopInfo(getDb());
}

export async function catalog(q: CatalogQuery) {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return listCatalog(getDb(), q);
}

/** Every product type's names, for chip and empty-state labels. */
export async function types() {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return productTypes(getDb());
}

export async function arrivals() {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return newArrivals(getDb());
}

export async function product(code: string) {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return getListedProduct(getDb(), code);
}

export async function lookFor(p: ProductDetail) {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return completeTheLook(getDb(), p);
}

export async function codes() {
  'use cache';
  cacheTag(TAGS.products);
  cacheLife('hours');
  return listedCodes(getDb());
}

/** Years since 1986 in Cairo, worked out once a day (Choice 6). */
export async function expertiseYears() {
  'use cache';
  cacheLife('days');
  return yearsOfExpertise(new Date());
}
