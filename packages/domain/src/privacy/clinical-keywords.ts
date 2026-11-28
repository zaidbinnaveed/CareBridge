/**
 * Clinical vocabulary the platform must never store (master plan, "Privacy and
 * compliance boundaries" #1 and #2).
 *
 * Used now to fail the build if any database model or field is named after
 * clinical content, and later (M5) as the default list for the free-text soft
 * warning on channel messages and handoff notes. In production the free-text
 * list will be admin-configurable, seeded from this default.
 *
 * Each entry is a lowercase phrase of one or more words. Identifiers are split
 * into words (camelCase, snake_case, kebab-case), and an identifier matches
 * when an entry's words appear consecutively in it. So `clinicalNote` matches
 * "clinical note", but `clinicalMinutes` and `note` do not.
 */
export const CLINICAL_KEYWORDS: readonly string[] = [
  // diagnoses and conditions
  'diagnosis',
  'diagnoses',
  'dx',
  'prognosis',
  'symptom',
  'symptoms',
  'icd',
  'medical condition',
  'medical history',
  'medical record',
  'medical records',
  // medications
  'medication',
  'medications',
  'meds',
  'prescription',
  'prescriptions',
  'rx',
  'dosage',
  'dose',
  'pharmacy',
  // vitals and measurements
  'vital',
  'vitals',
  'blood pressure',
  'bp reading',
  'heart rate',
  'pulse',
  'respiratory rate',
  'respiration',
  'oxygen saturation',
  'spo2',
  'sp o2',
  'temperature',
  'glucose',
  'bmi',
  // allergies
  'allergy',
  'allergies',
  'allergen',
  // labs and results
  'lab',
  'labs',
  'lab result',
  'test result',
  'test results',
  'pathology',
  'radiology',
  'imaging',
  // clinical documentation
  'clinical note',
  'clinical notes',
  'progress note',
  'progress notes',
  'nursing note',
  'nursing notes',
  'chart note',
  'charting',
  'assessment findings',
  'care plan text',
  'care plan details',
  'care plan content',
  'care plan body',
  // treatment
  'treatment',
  'treatments',
  'therapy',
  'surgery',
  'surgical',
  'immunization',
  'immunizations',
  'vaccination',
  'vaccinations',
  'cpt',
];

/**
 * Splits an identifier into lowercase words:
 * `carePlanText` -> [care, plan, text], `lab_result` -> [lab, result].
 * Digits stay attached to the letters before them: `spo2Value` -> [spo2, value],
 * but `SpO2Reading` -> [sp, o2, reading] (hence both "spo2" and "sp o2" below).
 */
export function identifierWords(identifier: string): string[] {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function containsPhrase(words: readonly string[], phrase: readonly string[]): boolean {
  if (phrase.length === 0 || phrase.length > words.length) return false;
  for (let i = 0; i + phrase.length <= words.length; i++) {
    if (phrase.every((p, j) => words[i + j] === p)) return true;
  }
  return false;
}

/** Clinical keywords found in an identifier (model, field or enum name). */
export function clinicalKeywordsInIdentifier(
  identifier: string,
  keywords: readonly string[] = CLINICAL_KEYWORDS,
): string[] {
  const words = identifierWords(identifier);
  return keywords.filter((k) => containsPhrase(words, k.split(' ')));
}

/** Splits free text into lowercase words (letters and digits only). */
export function textWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Privacy boundary #2: clinical keywords found in free text (channel messages,
 * handoff notes, family messages). This drives a SOFT warning that is shown
 * to the author and logged; it never blocks the message.
 */
export function clinicalKeywordsInText(
  text: string,
  keywords: readonly string[] = CLINICAL_KEYWORDS,
): string[] {
  const words = textWords(text);
  return keywords.filter((k) => containsPhrase(words, textWords(k)));
}
