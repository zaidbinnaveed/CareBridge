import { describe, expect, it } from 'vitest';
import {
  CLINICAL_KEYWORDS,
  clinicalKeywordsInIdentifier,
  identifierWords,
} from './clinical-keywords.ts';

describe('identifierWords', () => {
  it.each([
    ['carePlanCreated', ['care', 'plan', 'created']],
    ['lab_result', ['lab', 'result']],
    ['clinical-note', ['clinical', 'note']],
    ['HTTPRequest', ['http', 'request']],
    ['spo2Value', ['spo2', 'value']],
    ['EOC', ['eoc']],
  ])('%s -> %j', (input, words) => {
    expect(identifierWords(input)).toEqual(words);
  });
});

describe('clinicalKeywordsInIdentifier', () => {
  it.each([
    'diagnosis',
    'primaryDiagnosis',
    'medications',
    'currentMeds',
    'vitals',
    'bloodPressure',
    'heartRate',
    'allergies',
    'labResults',
    'clinicalNote',
    'clinical_notes',
    'progressNotes',
    'carePlanText',
    'carePlanDetails',
    'treatmentPlan',
    'Prescription',
    'SpO2Reading',
    'spo2',
  ])('flags %s', (name) => {
    expect(clinicalKeywordsInIdentifier(name)).not.toEqual([]);
  });

  // Fields the plan explicitly requires or that are operational, not clinical.
  it.each([
    'carePlanCreated',
    'carePlanCreatedAt',
    'documentationComplete',
    'questionnaireCompleted',
    'clinicalMinutes',
    'clinicalWarning',
    'note',
    'operationalInstructions',
    'labelText',
    'doseyNotAWord',
    'pingCheckEnabled',
    'CLINICAL_EXEC',
    'roleTier',
  ])('allows %s', (name) => {
    expect(clinicalKeywordsInIdentifier(name)).toEqual([]);
  });

  it('keeps the keyword list lowercase, trimmed and unique', () => {
    for (const k of CLINICAL_KEYWORDS) {
      expect(k).toBe(k.trim().toLowerCase());
      expect(k).not.toMatch(/\s{2,}/);
    }
    expect(new Set(CLINICAL_KEYWORDS).size).toBe(CLINICAL_KEYWORDS.length);
  });
});
