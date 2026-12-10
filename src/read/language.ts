// The language a recognition model is told to answer in. Every prompt Imennyk sends is English
// (AGENTS.md, «English for models»): Cyrillic costs two to three times the tokens. The reading
// itself is the exception: the words of the document stay as written, and the keywords and values
// of the notation and of JSON are contracts with the bank, so they do not change either.

/** The sentence every instruction to a reading model carries. */
export const ANSWER_LANGUAGE =
  "Answer in English. The reading itself is the exception: words of the document stay exactly as written (Cyrillic, pre-reform letters, Latin, abbreviations), and keywords, field names and values of the format stay as given. A literal value these instructions give in «» is written exactly so. Notes you write in your own words are in English.";
