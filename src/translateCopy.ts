/**
 * The Product Fest page's words, in each language the visitor can speak: the page talks in the language picked under
 * "My language". Language names come from Intl.DisplayNames, so they need no list here. Written by Claude, not checked
 * by native speakers: read them before the show.
 */
import type { Language } from './backend';

export interface Copy {
  /** The attract screen's line under the greeting. */
  hint: string;
  listening: string;
  myLanguage: string;
  original: string;
  tour: string;
  asr: string;
  mt: string;
  tts: string;
  next: string;
  deleted: string;
  nothing: string;
  tooShort: string;
  loading: string;
  mic: string;
  edit: string;
}

/** What the attract screen cycles through, one language after another. */
export const GREETINGS: Record<Language, string> = {
  pl: 'Powiedz coś.',
  en: 'Say something.',
  de: 'Sag etwas.',
  fr: 'Dis quelque chose.',
  es: 'Di algo.',
  it: "Di' qualcosa.",
  pt: 'Diz alguma coisa.',
};

export const COPY: Record<Language, Copy> = {
  pl: {
    hint: 'Naciśnij spację i powiedz zdanie. Usłyszysz je w sześciu językach, swoim własnym głosem.',
    listening: 'Słucham. Spacja kończy.',
    myLanguage: 'Mój język',
    original: 'Oryginał',
    tour: 'Twój głos w sześciu językach',
    asr: 'rozpoznaje mowę',
    mt: 'tłumaczy',
    tts: 'mówi twoim głosem',
    next: 'Następna osoba',
    deleted: 'Głos usunięty.',
    nothing: 'Nic nie słychać. Mów bliżej mikrofonu.',
    tooShort: 'Za krótko. Powiedz całe zdanie.',
    loading: 'Ładuję modele na GPU',
    mic: 'Mikrofon',
    edit: 'Kliknij, żeby poprawić; Enter tłumaczy od nowa.',
  },
  en: {
    hint: "Press space and say a sentence. You'll hear it in six languages, in your own voice.",
    listening: 'Listening. Space to finish.',
    myLanguage: 'My language',
    original: 'Original',
    tour: 'Your voice in six languages',
    asr: 'recognizes speech',
    mt: 'translates',
    tts: 'speaks in your voice',
    next: 'Next person',
    deleted: 'Voice deleted.',
    nothing: 'Nothing heard. Speak closer to the microphone.',
    tooShort: 'Too short. Say a whole sentence.',
    loading: 'Loading models onto the GPU',
    mic: 'Microphone',
    edit: 'Click to correct; Enter translates again.',
  },
  de: {
    hint: 'Drück die Leertaste und sag einen Satz. Du hörst ihn in sechs Sprachen, mit deiner eigenen Stimme.',
    listening: 'Ich höre zu. Leertaste zum Beenden.',
    myLanguage: 'Meine Sprache',
    original: 'Original',
    tour: 'Deine Stimme in sechs Sprachen',
    asr: 'erkennt Sprache',
    mt: 'übersetzt',
    tts: 'spricht mit deiner Stimme',
    next: 'Nächste Person',
    deleted: 'Stimme gelöscht.',
    nothing: 'Nichts gehört. Sprich näher am Mikrofon.',
    tooShort: 'Zu kurz. Sag einen ganzen Satz.',
    loading: 'Lade Modelle auf die GPU',
    mic: 'Mikrofon',
    edit: 'Zum Korrigieren klicken; Enter übersetzt neu.',
  },
  fr: {
    hint: "Appuie sur espace et dis une phrase. Tu l'entendras en six langues, avec ta propre voix.",
    listening: "J'écoute. Espace pour terminer.",
    myLanguage: 'Ma langue',
    original: 'Original',
    tour: 'Ta voix en six langues',
    asr: 'reconnaît la parole',
    mt: 'traduit',
    tts: 'parle avec ta voix',
    next: 'Personne suivante',
    deleted: 'Voix supprimée.',
    nothing: 'Rien entendu. Parle plus près du micro.',
    tooShort: 'Trop court. Dis une phrase entière.',
    loading: 'Chargement des modèles sur le GPU',
    mic: 'Micro',
    edit: 'Clique pour corriger ; Entrée retraduit.',
  },
  es: {
    hint: 'Pulsa espacio y di una frase. La oirás en seis idiomas, con tu propia voz.',
    listening: 'Escuchando. Espacio para terminar.',
    myLanguage: 'Mi idioma',
    original: 'Original',
    tour: 'Tu voz en seis idiomas',
    asr: 'reconoce la voz',
    mt: 'traduce',
    tts: 'habla con tu voz',
    next: 'Siguiente persona',
    deleted: 'Voz borrada.',
    nothing: 'No he oído nada. Habla más cerca del micrófono.',
    tooShort: 'Demasiado corto. Di una frase entera.',
    loading: 'Cargando modelos en la GPU',
    mic: 'Micrófono',
    edit: 'Haz clic para corregir; Intro traduce de nuevo.',
  },
  it: {
    hint: 'Premi spazio e di’ una frase. La sentirai in sei lingue, con la tua voce.',
    listening: 'Ti ascolto. Spazio per finire.',
    myLanguage: 'La mia lingua',
    original: 'Originale',
    tour: 'La tua voce in sei lingue',
    asr: 'riconosce la voce',
    mt: 'traduce',
    tts: 'parla con la tua voce',
    next: 'Prossima persona',
    deleted: 'Voce cancellata.',
    nothing: 'Non ho sentito nulla. Parla più vicino al microfono.',
    tooShort: 'Troppo corto. Di’ una frase intera.',
    loading: 'Carico i modelli sulla GPU',
    mic: 'Microfono',
    edit: 'Clicca per correggere; Invio traduce di nuovo.',
  },
  pt: {
    hint: 'Carrega no espaço e diz uma frase. Vais ouvi-la em seis línguas, com a tua própria voz.',
    listening: 'A ouvir. Espaço para terminar.',
    myLanguage: 'A minha língua',
    original: 'Original',
    tour: 'A tua voz em seis línguas',
    asr: 'reconhece a fala',
    mt: 'traduz',
    tts: 'fala com a tua voz',
    next: 'Próxima pessoa',
    deleted: 'Voz apagada.',
    nothing: 'Não ouvi nada. Fala mais perto do microfone.',
    tooShort: 'Demasiado curto. Diz uma frase inteira.',
    loading: 'A carregar modelos na GPU',
    mic: 'Microfone',
    edit: 'Clica para corrigir; Enter traduz de novo.',
  },
};

/** A language's name in `ui`'s language, capitalized: "angielski" → "Angielski". */
export function languageName(code: Language, ui: Language): string {
  const name = new Intl.DisplayNames([ui], { type: 'language' }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(ui) + name.slice(1);
}
