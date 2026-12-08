// Verify Extraction or Fall Back: code checks every record ID and span. Unsupported output never becomes a finding.
// If the model node is disabled, fails, times out or returns junk, the result is the rules-only packet, unchanged.
const prep = $('Load Scoped Notes and Build Prompt').first().json;
const resp = $input.first().json || {};
let modelStatus, parsed = null;
if (resp.message && typeof resp.message.content === 'string') {
  try { parsed = JSON.parse(resp.message.content); modelStatus = 'MODEL_OUTPUT_RECEIVED'; } catch (e) { modelStatus = 'MODEL_OUTPUT_UNPARSEABLE'; }
} else modelStatus = resp.error ? 'MODEL_CALL_FAILED' : 'MODEL_DISABLED';
const v = parsed ? verifyExtraction(parsed, prep.notes, prep.allowedFactTypes) : { accepted: [], rejected: [] };
return [{ json: {
  mode: 'AI_EXTRACTION_HINTS_ONLY', modelStatus, model: parsed ? (resp.model || prep.requestBody.model) : null, split: prep.split, notesInScope: prep.notes.map(n => n.recordId),
  rulesOnlyResultUnchanged: true,
  fallback: parsed ? null : 'Rules-only result stands. No model output was used.',
  acceptedFacts: v.accepted, rejectedFacts: v.rejected,
  rules: 'Accepted facts are reviewer hints with exact spans. They cannot add candidates, change a classification or trigger any action.'
} }];
