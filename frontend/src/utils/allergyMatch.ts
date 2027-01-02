export interface AllergyEntry {
  substance: string;
  reaction?: string | null;
}

export interface AllergyConflict {
  substance: string;
  reaction?: string;
  matchedBy: 'direct' | 'synonym';
}

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  [
    'амоксициллин',
    'amoxicillin',
    'амоксиклав',
    'amoksiklav',
    'синулокс',
    'synulox',
    'кламоксил',
    'clamoxyl',
    'кладакса',
    'амоксисан',
    'флемоксин',
    'аугментин',
    'пенициллин',
    'ампициллин',
  ],
  [
    'цефалоспорин',
    'цефтриаксон',
    'цефалексин',
    'цефазолин',
    'цефотаксим',
    'цефиксим',
    'конвения',
    'цефовецин',
  ],
  ['мелоксикам', 'мелоксидил', 'локсиком', 'метакам', 'мелоксивет', 'мовалис'],
  ['карпрофен', 'римадил', 'каропродил'],
  ['фирококсиб', 'превикокс'],
  ['робенакоксиб', 'онсиор'],
  ['азитромицин', 'сумамед', 'тилозин', 'эритромицин'],
  ['клиндамицин', 'антироб', 'линкомицин'],
  ['энрофлоксацин', 'байтрил', 'энроксил', 'марбофлоксацин', 'марфлоксин', 'ципрофлоксацин'],
  ['доксициклин', 'юнидокс', 'доксифин', 'тетрациклин'],
  ['ивермектин', 'селамектин', 'стронгхолд', 'моксидектин', 'адвокат', 'мильбемицин', 'мильбемакс'],
  ['курица', 'куриц', 'курин'],
  ['говядина', 'говядин', 'говяж'],
  ['молоко', 'молочн', 'лактоз'],
  ['рыба', 'рыбн', 'лосос'],
];

function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordsOf(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

function hasCommonPrefix(a: string, b: string, minLength: number): boolean {
  const limit = Math.min(a.length, b.length);
  if (limit < minLength) return false;
  let count = 0;
  while (count < limit && a[count] === b[count]) count += 1;
  return count >= minLength;
}

function matchesSubstring(medNorm: string, subNorm: string): boolean {
  const shorter = Math.min(medNorm.length, subNorm.length);
  return shorter >= 4 && (medNorm.includes(subNorm) || subNorm.includes(medNorm));
}

function matchesSharedRoot(medWords: string[], subWords: string[]): boolean {
  for (const mw of medWords) {
    for (const sw of subWords) {
      if (hasCommonPrefix(mw, sw, 5)) return true;
    }
  }
  return false;
}

function termMatches(normText: string, words: string[], term: string): boolean {
  const t = normalize(term);
  if (!t) return false;
  if (t.length >= 4 && normText.includes(t)) return true;
  return words.some((w) => w.startsWith(t) || (w.length >= 4 && t.startsWith(w)));
}

function matchesSynonymGroup(medNorm: string, medWords: string[], subNorm: string, subWords: string[]): boolean {
  for (const group of SYNONYM_GROUPS) {
    const medHits = group.some((term) => termMatches(medNorm, medWords, term));
    if (!medHits) continue;
    const subHits = group.some((term) => termMatches(subNorm, subWords, term));
    if (subHits) return true;
  }
  return false;
}

/** Finds pet allergies that directly or via known veterinary synonyms conflict with a medication name. */
export function findAllergyConflicts(medicationName: string, allergies: AllergyEntry[]): AllergyConflict[] {
  const medNorm = normalize(medicationName);
  if (!medNorm) return [];
  const medWords = wordsOf(medNorm);
  const seen = new Set<string>();
  const conflicts: AllergyConflict[] = [];

  for (const allergy of allergies) {
    const rawSubstance = allergy.substance.trim();
    const subNorm = normalize(rawSubstance);
    if (!subNorm || seen.has(subNorm)) continue;
    const subWords = wordsOf(subNorm);

    if (matchesSubstring(medNorm, subNorm)) {
      seen.add(subNorm);
      conflicts.push({
        substance: rawSubstance,
        reaction: allergy.reaction?.trim() || undefined,
        matchedBy: 'direct',
      });
    } else if (matchesSynonymGroup(medNorm, medWords, subNorm, subWords)) {
      seen.add(subNorm);
      conflicts.push({
        substance: rawSubstance,
        reaction: allergy.reaction?.trim() || undefined,
        matchedBy: 'synonym',
      });
    } else if (matchesSharedRoot(medWords, subWords)) {
      seen.add(subNorm);
      conflicts.push({
        substance: rawSubstance,
        reaction: allergy.reaction?.trim() || undefined,
        matchedBy: 'direct',
      });
    }
  }

  return conflicts;
}
