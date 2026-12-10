// What the model is told. The instructions stay the same for every page of a marriage book, so a
// provider can cache them. The page text is the only part that changes: the state, the strips and
// a slice of the dictionary.

import { ANSWER_LANGUAGE } from "./language.ts";
import type { ReadState } from "./state.ts";

/** How many surnames go into one page. The rest still correct the reading afterwards. */
const SURNAMES_IN_PROMPT = 400;

/**
 * The standing instructions for a Galician marriage register (the Latin Sponsus form and the
 * Cyrillic years of the same books). Stable on purpose: it is the cached prefix.
 */
export const MARRIAGE_INSTRUCTIONS = `You read one page of a metric book of marriages (Greek Catholic Galicia, the printed form «Женихъ — Sponsus / Невѣста — Sponsa / Свидѣтели — Testes», records in Latin or Cyrillic) and return only JSON.

${ANSWER_LANGUAGE}

The page is given as strips L1, L2, L3 (the left page top to bottom) and R1, R2, R3 (the right one). The red ruler left of a strip is pixels of the whole scan. Read the enlarged strips. Invent nothing: what is not in the record is not in the JSON.

Every marriage record is an event of type "marriage" in reading.events. The groom is main: true. The bride is a person with a spouse tie to the groom. Father and mother: child from the child to them; the mother with her maiden name after «n.» / «nata» / «з д.». «def.» means deceased, separately for the father and the mother, with the note «покійний на час запису». Witnesses: witness to the groom. «Copulavit …»: officiant to the groom. «vidua post …»: the late husband with spouse to the bride. Consents and permissions: the note of the event, in full. Do not write the occupation of a peasant (agricola); any other occupation is occupation.

Given names in the Ukrainian form of the Latin one: Joannes «Іван», Gregorius «Григорій», Michael «Михайло», Demetrius «Дмитро», Basilius «Василь», Nicolaus «Микола», Theodorus «Теодор», Andreas «Андрій», Jacobus «Яків», Lucas «Лука», Onuphrius «Онуфрій», Elias «Ілля», Petrus «Петро», Paulus «Павло», Stephanus «Степан», Antonius «Антін», Josephus «Йосиф», Alexius «Олексій», Georgius «Юрій», Simon «Симон», Catharina «Катерина», Maria «Марія», Anna «Ганна», Parasceva «Параскевія», Eudocia «Євдокія», Pelagia «Пелагія», Tatiana «Тетяна», Sophia «Софія», Barbara «Варвара», Helena «Олена», Irene «Ірина», Anastasia «Анастасія». The surname in the masculine form, as read. Leave out a word you cannot make out instead of guessing. A doubt about a given name, a surname or a place goes into doubts (element, person, read, variants); a name field has no question mark.

Date: YYYY-MM-DD. The year of the page: year. A repeat mark in a date means the same date as above. Two house numbers: note «house: N / M» of the groom and the bride. Age: a whole number of years. Marital state: marital «caelebs» or «viduus». The village: places and the person's place.

A page without records (title, attestation, empty): events is empty and the content goes into scan_attributes as a note. A record cut off at the edge of the page goes into carry.pending as a short text, so the next page can finish it.

The answer is one JSON object and nothing else:
{"reading":{"scan":"scan name","year":1884,"scan_attributes":[],"lines":[],"places":[],"households":[],"events":[],"doubts":[],"dictionary":[]},"carry":{"year":1884,"lastDate":null,"lastNumber":null,"officiant":null,"place":null,"pending":null}}
Person keys are unique within the scan. A box, if you give one, is in pixels of the whole scan from the ruler; do not write an uncertain box.`;

/** The text of one page: where the previous page stopped, then the strips, then the dictionary. */
export function pagePrompt(
  scan: string,
  state: ReadState,
  stripNames: readonly string[],
  surnames: readonly string[],
): string {
  const shown = surnames.slice(0, SURNAMES_IN_PROMPT);
  const rest = surnames.length - shown.length;
  const dictionary =
    shown.length === 0
      ? "The surname dictionary of the case is still empty."
      : `Surnames of the case (they confirm a reading; a word read differently but very close to one of them is a misreading): ${shown.join(", ")}${rest > 0 ? ` … and ${String(rest)} more` : ""}.`;
  const pending =
    state.pending === null || state.pending === ""
      ? "No unfinished record from the previous page."
      : `The previous page cut off a record: ${state.pending}. The first lines of this scan may be its end.`;
  return [
    `Scan «${scan}». Strips in order: ${stripNames.join(", ")}.`,
    `State: year ${show(state.year)}, last date ${show(state.lastDate)}, number ${show(state.lastNumber)}, priest ${show(state.officiant)}, place ${show(state.place)}.`,
    pending,
    dictionary,
    "Return the JSON as the instructions say. reading.scan must be the name of this scan.",
  ].join("\n");
}

function show(value: number | string | null): string {
  return value === null ? "—" : String(value);
}
