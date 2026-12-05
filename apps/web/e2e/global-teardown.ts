import { deleteE2eProducts } from './db';

/** After every project: the products and size systems the add/edit specs made (see global-setup.ts). */
export default async function globalTeardown() {
  await deleteE2eProducts();
}
