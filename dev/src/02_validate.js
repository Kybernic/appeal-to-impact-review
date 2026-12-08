// Validate Inputs: types, IDs, references, duplicates and conflicts. Blocks on structural errors; flags gaps without inventing data.
const state = clone($input.first().json);
if (isTerminal(state)) return [{ json: state }];
const d = state.data;
const errors = [], warnings = [], duplicatesRemoved = [], conflicts = [];
const OUTCOMES = ['OVERTURNED', 'DENIED', 'PENDING'];
const SCHEMA = {
  appeals: { appealId: 'id', decisionId: 'id', outcome: OUTCOMES, resolvedAt: 'ts?', reasonCode: 'str', evidenceIds: 'ids' },
  enforcementDecisions: { decisionId: 'id', sellerId: 'id', orderId: 'id', decidedAt: 'ts?', ruleId: 'id', ruleVersion: 'id', scope: 'str', signalConsumed: 'obj?', grounds: 'arr' },
  enforcementStates: { decisionId: 'id', state: ['ACTIVE', 'RESTORED', 'EXPIRED'], changedAt: 'ts', changeReason: 'str' },
  shipmentEvidence: { evidenceId: 'id', orderId: 'id', sellerId: 'id', carrierId: 'id?', feedScope: 'str?', feedBatchId: 'id?', shipmentDeadline: 'ts?', scanAt: 'ts?', platformVisibleAt: 'ts?', source: 'str' },
  evidenceDocuments: { evidenceId: 'id', kind: 'str', createdAt: 'ts', source: 'str', summary: 'str' },
  incidents: { incidentId: 'id', affectedRuleId: 'id', affectedRuleVersion: 'id', carrierId: 'id', feedScope: 'str?', affectedBatchIds: 'ids', status: ['CONFIRMED', 'SUSPECTED', 'NOT_CONFIRMED'], startAt: 'ts', endAt: 'ts', evidenceIds: 'ids' },
  reports: { recordId: 'id', decisionId: 'id?', orderId: 'id?', createdAt: 'ts', source: 'str', text: 'str?' },
  reviewNotes: { recordId: 'id', decisionId: 'id?', orderId: 'id?', createdAt: 'ts', source: 'str', text: 'str?' },
  manifests: { source: 'id', coveredFrom: 'ts', coveredTo: 'ts', extractedAt: 'ts', status: ['complete', 'partial'] }
};
const GROUND = { groundId: 'id', type: 'str', usesSignal: 'str?', sufficientAlone: 'bool', knownAt: 'ts?', evidenceIds: 'ids' };
const SIGNAL = { signal: 'str', evidenceId: 'id?', observedValue: 'str' };
function checkType(v, t) {
  if (Array.isArray(t)) return t.includes(v) ? null : 'must be one of ' + t.join('|');
  const opt = t.endsWith('?'); const base = opt ? t.slice(0, -1) : t;
  if (v === undefined) return 'is missing';
  if (v === null) return opt ? null : 'must not be null';
  if (base === 'id') return typeof v === 'string' && v.trim() !== '' ? null : 'must be a non-empty string ID';
  if (base === 'str') return typeof v === 'string' ? null : 'must be a string';
  if (base === 'bool') return typeof v === 'boolean' ? null : 'must be true or false';
  if (base === 'ts') return ts(v) !== null ? null : 'must be an ISO-8601 UTC timestamp like 2026-09-07T06:00:00Z';
  if (base === 'ids') return Array.isArray(v) && v.every(x => typeof x === 'string' && x.trim() !== '') ? null : 'must be an array of string IDs';
  if (base === 'arr') return Array.isArray(v) ? null : 'must be an array';
  if (base === 'obj') return typeof v === 'object' && !Array.isArray(v) ? null : 'must be an object';
  return 'unknown type';
}
function checkRow(row, schema, path) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push({ code: 'TYPE_ERROR', path, message: 'row must be an object' }); return false; }
  let ok = true;
  for (const [f, t] of Object.entries(schema)) { const msg = checkType(row[f], t); if (msg) { ok = false; errors.push({ code: msg.includes('timestamp') ? 'BAD_TIMESTAMP' : 'TYPE_ERROR', path: path + '.' + f, message: f + ' ' + msg }); } }
  return ok;
}
// 1. Tables and row types
for (const [table, schema] of Object.entries(SCHEMA)) {
  if (!Array.isArray(d[table])) { errors.push({ code: 'MISSING_TABLE', path: table, message: 'table ' + table + ' must be an array' }); d[table] = []; continue; }
  d[table].forEach((row, i) => {
    const path = table + '[' + i + ':' + (row && row[TABLE_KEYS[table]]) + ']';
    if (!checkRow(row, schema, path)) return;
    if (table === 'enforcementDecisions') {
      row.grounds.forEach((g, j) => checkRow(g, GROUND, path + '.grounds[' + j + ']'));
      if (row.signalConsumed) checkRow(row.signalConsumed, SIGNAL, path + '.signalConsumed');
    }
    if (table === 'incidents' && ts(row.startAt) !== null && ts(row.endAt) !== null && ts(row.startAt) >= ts(row.endAt)) errors.push({ code: 'BAD_INTERVAL', path, message: 'startAt must be before endAt' });
  });
}
// 2. Deduplicate identical rows by stable ID; report (never resolve) conflicting rows
for (const table of Object.keys(SCHEMA)) {
  const key = TABLE_KEYS[table]; const groups = new Map();
  for (const row of d[table]) { const id = row && row[key]; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(row); }
  const clean = [];
  for (const [id, rows] of [...groups.entries()].sort((a, b) => cmp(String(a[0]), String(b[0])))) {
    const distinct = [...new Map(rows.map(r => [canon(r), r])).values()];
    if (rows.length > distinct.length) duplicatesRemoved.push({ table, id, removed: rows.length - distinct.length });
    if (distinct.length > 1) conflicts.push({ table, id, versions: distinct.map(clone).sort((a, b) => cmp(canon(a), canon(b))) });
    else clean.push(distinct[0]);
  }
  d[table] = clean;
}
// 3. References
const decisionIds = new Set(d.enforcementDecisions.map(x => x.decisionId).concat(conflicts.filter(c => c.table === 'enforcementDecisions').map(c => c.id)));
const evidenceIds = new Set(d.shipmentEvidence.map(x => x.evidenceId).concat(d.evidenceDocuments.map(x => x.evidenceId), conflicts.filter(c => c.table === 'shipmentEvidence' || c.table === 'evidenceDocuments').map(c => c.id)));
const orderIds = new Set(d.enforcementDecisions.map(x => x.orderId).concat(d.shipmentEvidence.map(x => x.orderId)));
d.appeals.forEach(a => { if (!decisionIds.has(a.decisionId)) errors.push({ code: 'BROKEN_REFERENCE', path: 'appeals[' + a.appealId + '].decisionId', message: 'decision ' + a.decisionId + ' not found' }); });
d.enforcementStates.forEach(s => { if (!decisionIds.has(s.decisionId)) errors.push({ code: 'BROKEN_REFERENCE', path: 'enforcementStates[' + s.decisionId + ']', message: 'state refers to unknown decision ' + s.decisionId }); });
for (const t of ['reports', 'reviewNotes']) d[t].forEach(r => {
  if (r.decisionId && !decisionIds.has(r.decisionId)) errors.push({ code: 'BROKEN_REFERENCE', path: t + '[' + r.recordId + '].decisionId', message: 'decision ' + r.decisionId + ' not found' });
  if (r.orderId && !orderIds.has(r.orderId)) warnings.push({ code: 'UNLINKED_ORDER', path: t + '[' + r.recordId + ']', message: 'order ' + r.orderId + ' not found in decisions or shipment evidence' });
});
const refs = [];
d.appeals.forEach(a => a.evidenceIds.forEach(e => refs.push(['appeals[' + a.appealId + ']', e])));
d.incidents.forEach(i => i.evidenceIds.forEach(e => refs.push(['incidents[' + i.incidentId + ']', e])));
d.enforcementDecisions.forEach(x => { x.grounds.forEach(g => g.evidenceIds.forEach(e => refs.push(['enforcementDecisions[' + x.decisionId + '].' + g.groundId, e]))); if (x.signalConsumed && x.signalConsumed.evidenceId) refs.push(['enforcementDecisions[' + x.decisionId + '].signalConsumed', x.signalConsumed.evidenceId]); });
refs.forEach(([path, e]) => { if (!evidenceIds.has(e)) warnings.push({ code: 'MISSING_EVIDENCE_RECORD', path, message: 'evidence ' + e + ' is referenced but not in any export' }); });
const stateIds = new Set(d.enforcementStates.map(s => s.decisionId));
d.enforcementDecisions.forEach(x => { if (!stateIds.has(x.decisionId)) warnings.push({ code: 'MISSING_CURRENT_STATE', path: 'enforcementStates', message: 'no current state for ' + x.decisionId }); });
// 4. Source coverage
for (const table of Object.keys(SCHEMA).filter(t => t !== 'manifests')) {
  const m = d.manifests.find(x => x.source === table);
  if (!m) warnings.push({ code: 'SOURCE_WITHOUT_MANIFEST', path: table, message: 'no export manifest; coverage treated as unknown' });
  else if (m.status === 'partial') warnings.push({ code: 'PARTIAL_SOURCE', path: table, message: table + ' export is marked partial' });
}
conflicts.forEach(c => warnings.push({ code: 'SOURCE_CONFLICT', path: c.table + '[' + c.id + ']', message: c.versions.length + ' different rows share this ID; none was picked' }));
const order = (a, b) => cmp(a.code + a.path, b.code + b.path);
state.validation = { errors: errors.sort(order), warnings: warnings.sort(order), duplicatesRemoved, conflicts };
state.status = errors.length ? 'BLOCKED_INVALID_INPUT' : 'VALIDATED';
if (errors.length) state.statusReason = 'INVALID_FIXTURE';
return [{ json: state }];
