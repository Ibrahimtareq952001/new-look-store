/**
 * Cache tags for the public site. P5 calls updateTag(TAGS.products) after any product,
 * colour, size or photo edit, and updateTag(TAGS.settings) after a settings edit.
 */
export const TAGS = { products: 'products', settings: 'settings' } as const;
