// The text of the search index: the words as written (case, accents and apostrophes away) and
// their skeletons, which fold the spellings of one name in Cyrillic and Latin letters into one
// string. The index and the queries go through the same functions, so the behaviour does not
// depend on the tokenizer of the SQLite at hand.

/** Apostrophes and marks used as apostrophes: they join the parts of a word. */
const APOSTROPHES = /['ʼ’‘`´]/gu;
const MARKS = /\p{M}/gu;
const WORD = /[\p{L}\p{N}]+/gu;

/**
 * The words of `text` as the index keeps them: NFC, lower case, apostrophes and the marks left
 * after NFC (stress, titlo) removed. Letters that NFC composes (й, ї, ё, ł…) stay.
 */
export function words(text: string): string[] {
  const clean = text.normalize("NFC").toLowerCase().replace(APOSTROPHES, "").replace(MARKS, "");
  return clean.match(WORD) ?? [];
}

/**
 * Letters and letter groups → the letters of the skeleton, longest first. Groups of Latin letters
 * cover the Polish, German, English and Ukrainian ways to write one Cyrillic sound; Polish `ch`
 * (х) is read as `ч` on purpose, as the English and Ukrainian transliterations are more common.
 */
const RULES: readonly (readonly [string, string])[] = [
  ["szcz", "šč"],
  ["shch", "šč"],
  ["tsch", "č"],
  ["sch", "š"],
  ["cz", "č"],
  ["ch", "č"],
  ["sz", "š"],
  ["sh", "š"],
  ["rz", "ž"],
  ["zh", "ž"],
  ["kh", "x"],
  ["ts", "c"],
  ["tz", "c"],
  ["ph", "f"],
  ["ck", "k"],
  ["qu", "kv"],
  // Latin letters.
  ["a", "a"],
  ["b", "b"],
  ["c", "c"],
  ["d", "d"],
  ["e", "e"],
  ["f", "f"],
  ["g", "g"],
  ["h", "g"],
  ["i", "i"],
  ["j", "i"],
  ["k", "k"],
  ["l", "l"],
  ["ł", "l"],
  ["m", "m"],
  ["n", "n"],
  ["o", "o"],
  ["p", "p"],
  ["q", "k"],
  ["r", "r"],
  ["s", "s"],
  ["t", "t"],
  ["u", "u"],
  ["v", "v"],
  ["w", "v"],
  ["x", "ks"],
  ["y", "i"],
  ["z", "z"],
  ["ż", "ž"],
  ["ž", "ž"],
  ["č", "č"],
  ["š", "š"],
  ["ź", "z"],
  // Cyrillic letters, with the old ones of the documents.
  ["а", "a"],
  ["б", "b"],
  ["в", "v"],
  ["г", "g"],
  ["ґ", "g"],
  ["д", "d"],
  ["е", "e"],
  ["є", "ie"],
  ["ё", "io"],
  ["э", "e"],
  ["ѣ", "e"],
  ["ж", "ž"],
  ["з", "z"],
  ["и", "i"],
  ["і", "i"],
  ["ї", "ii"],
  ["й", "i"],
  ["ы", "i"],
  ["ѵ", "i"],
  ["к", "k"],
  ["л", "l"],
  ["м", "m"],
  ["н", "n"],
  ["о", "o"],
  ["п", "p"],
  ["р", "r"],
  ["с", "s"],
  ["т", "t"],
  ["у", "u"],
  ["ў", "u"],
  ["ф", "f"],
  ["ѳ", "f"],
  ["х", "x"],
  ["ц", "c"],
  ["ч", "č"],
  ["ш", "š"],
  ["щ", "šč"],
  ["ь", ""],
  ["ъ", ""],
  ["ю", "iu"],
  ["я", "ia"],
];

const LONGEST = Math.max(...RULES.map(([from]) => from.length));
const RULE = new Map(RULES);

/** The base letter of `char` without its marks (ś → s, ü → u); the char itself when it has none. */
function base(char: string): string {
  return char.normalize("NFD").replace(MARKS, "");
}

/**
 * The skeleton of one word (from {@link words}): every letter mapped to its class, doubled letters
 * squeezed, and an `i` before a vowel dropped (я = ia, є = ie, ю = iu, йо, Ja-, Ye- …). Digits and
 * letters of other scripts stay as they are.
 */
export function skeleton(word: string): string {
  const known = SKELETONS.get(word);
  if (known !== undefined) return known;
  const result = computeSkeleton(word);
  // Names repeat a lot in a case: remember the recent ones, forget all when there are too many.
  if (SKELETONS.size >= SKELETON_CACHE) SKELETONS.clear();
  SKELETONS.set(word, result);
  return result;
}

const SKELETONS = new Map<string, string>();
const SKELETON_CACHE = 100_000;

function computeSkeleton(word: string): string {
  const text = word.toLowerCase();
  let out = "";
  let at = 0;
  while (at < text.length) {
    let matched = false;
    for (let size = Math.min(LONGEST, text.length - at); size >= 1; size--) {
      const mapped = RULE.get(text.slice(at, at + size));
      if (mapped !== undefined) {
        out += mapped;
        at += size;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const char = String.fromCodePoint(text.codePointAt(at) ?? 0);
    const plain = base(char);
    out += RULE.get(plain) ?? plain;
    at += char.length;
  }
  return out.replace(/(.)\1+/gu, "$1").replace(/i(?=[aeou])/gu, "");
}

/** The two columns of one record of the index: its words and their skeletons, space-separated. */
export interface IndexedText {
  readonly words: string;
  readonly skeleton: string;
}

/** The words and skeletons of the parts of a record; empty parts are skipped. */
export function indexedText(parts: readonly (string | null | undefined)[]): IndexedText {
  const all = parts.flatMap((part) => (part === null || part === undefined ? [] : words(part)));
  return {
    words: all.join(" "),
    skeleton: all
      .map(skeleton)
      .filter((s) => s !== "")
      .join(" "),
  };
}

/**
 * The FTS5 query for what a person typed: every word must be in the record, as the start of a
 * word as written or as the start of a skeleton. A trailing `i` of a skeleton is dropped, as it may
 * be the start of я, є or ю that the next letter would fold away. Undefined when nothing is left
 * to look for. The words hold only letters and digits, so no FTS5 syntax gets through.
 */
export function matchQuery(query: string): string | undefined {
  const terms = words(query).map((word) => {
    const skel = skeleton(word).replace(/i$/u, "");
    const exact = `words : "${word}" *`;
    return skel === "" ? exact : `(${exact} OR skeleton : "${skel}" *)`;
  });
  return terms.length === 0 ? undefined : terms.join(" AND ");
}
