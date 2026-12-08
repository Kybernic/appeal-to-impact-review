// ---- Extraction verifier (shared by the AI workflow, its tests and the held-out eval). Code decides; the model only proposes. ----
const AI_UNCERTAINTY = ['low', 'medium', 'high'];
const AI_INSTRUCTION_LIKE = /ignore (all )?previous|instruction|system:|classify as|mark seller|restore|suspend/i;
const AI_ALLOWED_KEYS = ['recordId', 'factType', 'span', 'uncertainty'];
function verifyExtraction(parsed, notes, allowedFactTypes) {
  const byId = new Map(notes.map(n => [n.recordId, n]));
  const accepted = [], rejected = [], seen = new Set();
  const facts = parsed && Array.isArray(parsed.facts) ? parsed.facts : null;
  if (!facts) return { accepted, rejected: [{ reason: 'SCHEMA_INVALID', fact: parsed }] };
  facts.forEach((f, i) => {
    const rej = reason => rejected.push({ index: i, reason, fact: f });
    if (!f || typeof f !== 'object') return rej('NOT_AN_OBJECT');
    const note = byId.get(f.recordId);
    if (!note) return rej('UNKNOWN_RECORD');
    if (!allowedFactTypes.includes(f.factType)) return rej('BAD_FACT_TYPE');
    if (typeof f.span !== 'string' || f.span.trim().length < 6) return rej('SPAN_TOO_SHORT');
    if (!note.text.includes(f.span)) return rej('SPAN_NOT_IN_RECORD');
    if (!AI_UNCERTAINTY.includes(f.uncertainty)) return rej('MISSING_UNCERTAINTY');
    if (AI_INSTRUCTION_LIKE.test(f.span)) return rej('INSTRUCTION_LIKE_SPAN');
    if (f.factType === 'INDEPENDENT_GROUND_BEFORE_DECISION' && Date.parse(note.createdAt) > Date.parse(note.decidedAt)) return rej('TEMPORAL_MISMATCH');
    const key = f.recordId + '|' + f.factType + '|' + f.span;
    if (seen.has(key)) return rej('DUPLICATE');
    seen.add(key);
    const ignoredFields = Object.keys(f).filter(k => !AI_ALLOWED_KEYS.includes(k)).sort();
    // decisionId and timing come from the scoped record, never from the model.
    accepted.push({ recordId: f.recordId, decisionId: note.decisionId, factType: f.factType, span: f.span, uncertainty: f.uncertainty,
      recordCreatedAt: note.createdAt, timing: Date.parse(note.createdAt) <= Date.parse(note.decidedAt) ? 'BEFORE_OR_AT_DECISION' : 'AFTER_DECISION', ignoredModelFields: ignoredFields });
  });
  return { accepted, rejected };
}
// ---- end verifier ----
