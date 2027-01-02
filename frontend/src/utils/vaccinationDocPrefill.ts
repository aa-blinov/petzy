const GENERIC_VACCINATION_DOC_TITLE =
  /^(?:(?:вет(?:\.|еринарный)?\s*)?паспорт|сертификат|справка(?:\s+о\s+прививк\p{L}*)?|прививк[аи])(?=$|[\s,.:;()-])/iu;

export interface VaccinationDocPrefillInput {
  id: string;
  title: string;
  document_date?: string | null;
  expires_at?: string | null;
  filedDate: string;
}

export interface VaccinationDocPrefillResult {
  title: string;
  date: string;
  next_due: string;
  document_ids: string[];
}

/** Prefills a vaccination record created from an uploaded certificate or vet passport without copying generic container titles. */
export function buildVaccinationDocPrefill(doc: VaccinationDocPrefillInput): VaccinationDocPrefillResult {
  const trimmedTitle = doc.title.trim();
  const isGeneric = GENERIC_VACCINATION_DOC_TITLE.test(trimmedTitle);
  const docDate = doc.document_date && /^\d{4}-\d{2}-\d{2}$/.test(doc.document_date) ? doc.document_date : '';
  const baseDate = docDate || doc.filedDate;
  const expiredOnArrival = Boolean(doc.expires_at && baseDate && doc.expires_at <= baseDate);

  return {
    title: isGeneric ? '' : trimmedTitle,
    date: expiredOnArrival ? '' : baseDate,
    next_due: expiredOnArrival ? '' : (doc.expires_at ?? ''),
    document_ids: [doc.id],
  };
}
