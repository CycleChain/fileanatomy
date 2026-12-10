export type Lang = 'en' | 'tr';

/** English is the default language and lives at the site root; Turkish under /tr/. */
export const LANGS: Lang[] = ['en', 'tr'];

/** Picks one of two inline strings: t('Width', 'Genişlik'). Keeps each text next to the code that uses it. */
export type T = (en: string, tr: string) => string;

export const translator = (lang: Lang): T => (lang === 'tr' ? (_en, tr) => tr : (en) => en);

export const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US');
