// The languages, on their own: `translate.ts` carries every sentence of the
// product in three languages, and a page with its own short dictionary (the
// Company Owner's app) must be able to know the language without it.
export type Locale = 'en' | 'ru' | 'uz';

export const locales: Locale[] = ['en', 'ru', 'uz'];

export const defaultLocale: Locale = 'uz';
