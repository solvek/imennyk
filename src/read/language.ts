// The languages of a reading. Every prompt Imennyk sends is English (AGENTS.md, «English for
// models»): Cyrillic costs two to three times the tokens, and only a model reads the prompt. What a
// person reads keeps the person's language: the notes and doubt comments of a reading go into the
// bank and are shown in the Gortach, so they are Ukrainian, the language of the people who review
// banks. The words of the document stay as written, and the keywords and values of the notation and
// of JSON are contracts with the bank, so they do not change either.

/** The sentence every instruction to a reading model carries. */
export const ANSWER_LANGUAGE =
  "These instructions are in English; a person reads what you write into the file. Words of the document stay exactly as written (Cyrillic, pre-reform letters, Latin, abbreviations). Keywords, field names and values of the format stay as given, and a literal value these instructions give in «» is written exactly so. Notes and doubt comments in your own words are in Ukrainian, the language of the person who reviews the bank.";
