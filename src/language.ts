/**
 * The language a text is written in, among Reverb's seven: its common words, plus the letters only some of the
 * languages use. Too little to go on (a name, a number) and it answers the voice's own language instead, so a voice
 * speaks any of the seven without anyone picking one.
 */
import type { Language } from './backend';

// ponytail: a word list, not a model. Fine for the sentences people type here; a real detector if short mixed-language
// texts get misread.
const WORDS: Record<Language, string> = {
  en: "the and is are you your i i'm i'll it's of to that this with for have be what me my we not but",
  de: 'der die das und ist ich nicht mit sie ein eine zu auf du mir dir sind auch wie was es ihr wir aber',
  fr: "le les et est je vous tu une des pas que qui dans pour avec ce sur mais suis c'est moi nous il elle ils va fait au aux du ne très j'ai aujourd'hui",
  es: 'el los las y es que en un una por con para no lo del soy yo qué está hola pero muy mi',
  it: 'il e è che di un una per non sono mi ti con della lo gli ciao io ho sei anche ma',
  pl: 'i w z na się nie jest to że do jak co mam ale jestem tak mi czy już',
  pt: 'o os as e é que de em um uma não com para eu você do da sou olá mas',
};
const LETTERS: Record<Language, string> = {
  en: '', de: 'äöüß', fr: 'àâçèêëîïôûùœ', es: 'ñ¿¡áíú', it: 'àèìòù', pl: 'ąćęłńśźż', pt: 'ãõâêô',
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([l, w]) => [l, new Set(w.split(' '))])) as Record<
  Language,
  Set<string>
>;

/** `text`'s language, or `fallback` when no language clearly leads. */
export function detectLanguage(text: string, fallback: Language): Language {
  const lower = text.toLowerCase();
  const words = lower.match(/[\p{L}']+/gu) ?? [];
  const score = (l: Language) =>
    words.filter((w) => SETS[l].has(w)).length + 2 * [...LETTERS[l]].filter((c) => lower.includes(c)).length;
  const ranked = (Object.keys(WORDS) as Language[]).map((l) => [l, score(l)] as const).sort((a, b) => b[1] - a[1]);
  const [[best, top], [, second]] = ranked as [readonly [Language, number], readonly [Language, number]];
  return top >= 2 && top > second ? best : fallback;
}
