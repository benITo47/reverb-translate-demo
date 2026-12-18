/**
 * Text as the model was trained to read it, the same as prepare_text in the Python package: Verbalis reads numbers,
 * dates, money, units, symbols and abbreviations out as words; then brackets go and spaces collapse.
 * Each language's rules load on their own (16-96 KB), as soon as the language is picked, so speaking doesn't wait.
 */
import { Verbalizer } from 'verbalis/core';
import type { Language } from './backend';

const RULES: Record<Language, () => Promise<{ language: () => ConstructorParameters<typeof Verbalizer>[0] }>> = {
  en: () => import('verbalis/en'), de: () => import('verbalis/de'), fr: () => import('verbalis/fr'),
  es: () => import('verbalis/es'), it: () => import('verbalis/it'), pl: () => import('verbalis/pl'),
  pt: () => import('verbalis/pt'),
};
const loaded = new Map<Language, Promise<Verbalizer>>();

/** Starts loading a language's rules; call it when the language is picked. */
export function preload(language: Language): Promise<Verbalizer> {
  let v = loaded.get(language);
  if (!v) {
    v = RULES[language]().then((m) => new Verbalizer(m.language()));
    v.catch(() => loaded.delete(language)); // a failed load (say, offline) is tried again next time
    loaded.set(language, v);
  }
  return v;
}

/** The text verbalized in its language, without brackets, single-spaced and lowercased. */
export async function prepareText(text: string, language: Language): Promise<string> {
  const said = (await preload(language)).process(text);
  return said.replace(/[()[\]{}]/g, '').split(/\s+/).join(' ').trim().toLowerCase();
}
