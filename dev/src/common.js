// ---- Shared helpers (identical copy in every stage node; read-only, no I/O) ----
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
function ts(v) { if (typeof v !== 'string' || !ISO_RE.test(v)) return null; const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function sortKeys(v) { if (Array.isArray(v)) return v.map(sortKeys); if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = sortKeys(v[k]); return o; } return v; }
function canon(v) { return JSON.stringify(sortKeys(v)); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
const TERMINAL_STATUSES = ['BLOCKED_INVALID_INPUT', 'BLOCKED_UNRESOLVED_SEED', 'NOT_ELIGIBLE', 'NEEDS_INVESTIGATION'];
function isTerminal(s) { return TERMINAL_STATUSES.includes(s.status); }
const TABLE_KEYS = { appeals: 'appealId', enforcementDecisions: 'decisionId', enforcementStates: 'decisionId', shipmentEvidence: 'evidenceId', evidenceDocuments: 'evidenceId', incidents: 'incidentId', reports: 'recordId', reviewNotes: 'recordId', manifests: 'source' };
const CARRIER_SIGNAL = 'CARRIER_FIRST_SCAN';
const SYSTEMIC_REASON_CODES = ['PLATFORM_CARRIER_FEED_DELAY', 'PLATFORM_DATA_ERROR', 'RULE_DEFECT'];
// Untrusted free text: never parsed or executed. Only a short, flattened excerpt is ever shown.
function excerpt(text) { if (typeof text !== 'string') return null; const flat = text.replace(/[\u0000-\u001f\u007f`*_#<>\[\]|]/g, ' ').replace(/\s+/g, ' ').trim(); return flat.length > 120 ? flat.slice(0, 117) + '...' : flat; }
// Per-run indexes (never serialised between nodes) so lookups stay O(1) at large volume.
const __IDX = new WeakMap();
function indexOf(data) {
  let x = __IDX.get(data); if (x) return x;
  const group = (rows, key) => { const m = new Map(); for (const r of rows || []) { const k = r[key]; if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  x = { shipByOrder: group(data.shipmentEvidence, 'orderId'), stateByDecision: new Map((data.enforcementStates || []).map(r => [r.decisionId, r])), decisionById: new Map((data.enforcementDecisions || []).map(r => [r.decisionId, r])),
    decisionsBySeller: group(data.enforcementDecisions, 'sellerId'), appealsByDecision: group(data.appeals, 'decisionId'),
    reportsByDecision: group(data.reports, 'decisionId'), reportsByOrder: group(data.reports, 'orderId'), notesByDecision: group(data.reviewNotes, 'decisionId'), notesByOrder: group(data.reviewNotes, 'orderId') };
  __IDX.set(data, x); return x;
}
// Join a decision to its shipment evidence by orderId + sellerId, preferring the evidence the decision actually consumed.
function resolveShipment(dec, data, validation) {
  const conflicts = (validation && validation.conflicts) || [];
  const refId = dec.signalConsumed && dec.signalConsumed.evidenceId ? dec.signalConsumed.evidenceId : null;
  const conflict = conflicts.length ? conflicts.find(c => c.table === 'shipmentEvidence' && (c.id === refId || c.versions.some(v => v.orderId === dec.orderId))) : null;
  if (conflict) return { status: 'SOURCE_CONFLICT', evidenceId: conflict.id, versions: conflict.versions };
  let rows = (indexOf(data).shipByOrder.get(dec.orderId) || []).slice();
  if (refId) rows = rows.filter(r => r.evidenceId === refId);
  if (rows.length === 0) return { status: 'MISSING_SHIPMENT_RECORD', evidenceId: refId };
  if (rows.length > 1) return { status: 'AMBIGUOUS_SHIPMENT_RECORD', evidenceIds: rows.map(r => r.evidenceId).sort(cmp) };
  const row = rows[0];
  if (row.sellerId !== dec.sellerId) return { status: 'SELLER_ORDER_MISMATCH', evidenceId: row.evidenceId };
  return { status: 'OK', row };
}
function incidentScopeMatch(dec, row, inc) {
  const t = ts(dec.decidedAt);
  return inc.affectedRuleId === dec.ruleId && inc.affectedRuleVersion === dec.ruleVersion &&
    row.carrierId === inc.carrierId && (inc.feedScope == null || row.feedScope === inc.feedScope) &&
    inc.affectedBatchIds.includes(row.feedBatchId) && t !== null && t >= ts(inc.startAt) && t < ts(inc.endAt);
}
// ---- end shared helpers ----
