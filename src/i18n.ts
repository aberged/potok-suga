// The app's words. Potok's page says its language on the frame's <html lang>
// ("sr", "sr-Cyrl" or "en"), and nothing else tells an app. Serbian is the
// reference, as in Potok, and Cyrillic comes from it. `{0}`, `{1}` are filled
// in after the conversion, so names and keys stay as they are.

const sr = {
  title: 'Šuga',
  joining: 'Ulazim u sobu…',
  waiting: 'Čekamo još nekoga',
  waitingHint: 'Šuga počinje kad u sobi budu bar dvoje. Pozovi nekoga iz grupe da otvori igru.',
  round: 'Runda',
  roundOver: 'Kraj runde',
  nextRound: 'Nova runda za {0} s',
  youAreIt: 'Ti si šuga!',
  isIt: '{0} je šuga',
  standsStill: 'stoji još {0} s',
  hint: 'Strelice ili {0}, drži miš ili vuci prstom po areni. Beži od šuge u crvenom krugu, a kad si ti šuga, dodirni nekoga.',
  hintClick: 'Klikni u arenu, pa strelice ili {0}. Može i da držiš miš ili vučeš prstom. Beži od šuge u crvenom krugu, a kad si ti šuga, dodirni nekoga.',
  focusHint: 'Klikni u arenu da bi strelice i {0} radile.',
  lockHint: 'Klikni u arenu da zaključaš miš, {0} ga pušta.',
  fullscreen: 'Ceo ekran',
  exitFullscreen: 'Izađi iz celog ekrana',
  results: 'Rezultati',
  lastRounds: 'Poslednje runde',
  noRounds: 'Još nema odigranih rundi.',
  close: 'Zatvori',
  asIt: '{0} s kao šuga',
  winner: 'pobednik',
  you: 'ti',
  logIn: 'Prijavi se da igraš',
  guestText: 'Šugu igraju članovi grupe koji su tu.',
  notMember: 'Šugu igraju samo članovi grupe.',
  unavailable: 'Otvori stranicu grupe da igraš.',
  failed: 'Ulazak u sobu nije uspeo.',
  retry: 'Pokušaj ponovo',
  otherPage: 'Igraš u drugom prozoru.',
  playHere: 'Igraj ovde',
};

export type Key = keyof typeof sr;

const en: Record<Key, string> = {
  title: 'Tag',
  joining: 'Joining the room…',
  waiting: 'Waiting for someone else',
  waitingHint: 'Tag starts when at least two are in the room. Ask someone in the group to open the game.',
  round: 'Round',
  roundOver: 'Round over',
  nextRound: 'Next round in {0} s',
  youAreIt: 'You are it!',
  isIt: '{0} is it',
  standsStill: 'stands still {0} s more',
  hint: 'Arrow keys or {0}, hold the mouse or drag a finger on the arena. Run from whoever is in the red ring, and when you are it, touch someone.',
  hintClick: 'Click the arena, then arrow keys or {0}. You can also hold the mouse or drag a finger. Run from whoever is in the red ring, and when you are it, touch someone.',
  focusHint: 'Click the arena for the arrow keys and {0} to work.',
  lockHint: 'Click the arena to lock the mouse, {0} lets it go.',
  fullscreen: 'Full screen',
  exitFullscreen: 'Leave full screen',
  results: 'Results',
  lastRounds: 'Latest rounds',
  noRounds: 'No rounds played yet.',
  close: 'Close',
  asIt: '{0} s as it',
  winner: 'winner',
  you: 'you',
  logIn: 'Log in to play',
  guestText: 'Tag is played by the members of the group who are here.',
  notMember: 'Only the members of the group play tag.',
  unavailable: 'Open the group page to play.',
  failed: 'Joining the room did not work.',
  retry: 'Try again',
  otherPage: 'You are playing in another window.',
  playHere: 'Play here',
};

const LETTERS: Record<string, string> = {
  a: 'а', b: 'б', c: 'ц', č: 'ч', ć: 'ћ', d: 'д', đ: 'ђ', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и',
  j: 'ј', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', š: 'ш', t: 'т', u: 'у',
  v: 'в', z: 'з', ž: 'ж',
};

const PAIRS: Record<string, string> = { lj: 'љ', nj: 'њ', dž: 'џ' };

/** Serbian Latin as Cyrillic: the app's own words, never what people typed. */
export function toCyrillic(text: string): string {
  return text.replace(/lj|nj|dž|[a-zčćđšž]/giu, (latin) => {
    const lower = latin.toLowerCase();
    const cyrillic = PAIRS[lower] ?? LETTERS[lower] ?? latin;

    return latin[0] === latin[0].toUpperCase() && latin[0] !== latin[0].toLowerCase()
      ? cyrillic.toUpperCase()
      : cyrillic;
  });
}

export type Language = 'sr' | 'sr-Cyrl' | 'en';

export function language(tag: string): Language {
  if (tag === 'en') return 'en';
  return tag === 'sr-Cyrl' ? 'sr-Cyrl' : 'sr';
}

export function translator(tag: string) {
  const lang = language(tag);

  return (key: Key, ...fill: (string | number)[]): string => {
    const words = lang === 'en' ? en[key] : lang === 'sr-Cyrl' ? toCyrillic(sr[key]) : sr[key];
    return words.replace(/\{(\d)\}/g, (_, index: string) => String(fill[Number(index)] ?? ''));
  };
}

export type Translate = ReturnType<typeof translator>;

/** Seconds with one decimal, the way the language writes them. */
export function seconds(ms: number, tag: string): string {
  return (ms / 1000).toLocaleString(language(tag) === 'en' ? 'en' : 'sr-Latn', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** A clock: 0:42. */
export function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
