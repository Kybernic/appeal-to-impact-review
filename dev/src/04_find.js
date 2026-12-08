// Find Candidate Decisions: searches ENFORCEMENT HISTORY (not the appeals queue) by rule+version, [start, end) on decidedAt, carrier/feed scope and batch.
const state = clone($input.first().json);
if (isTerminal(state)) return [{ json: state }];
const d = state.data, v = state.validation, inc = state.incident;
const start = ts(inc.startAt), end = ts(inc.endAt);
const candidates = [], excluded = [];
const decisions = d.enforcementDecisions.slice().sort((a, b) => cmp(a.decisionId, b.decisionId));
for (const dec of decisions) {
  const base = { decisionId: dec.decisionId, sellerId: dec.sellerId, orderId: dec.orderId };
  if (dec.ruleId !== inc.affectedRuleId) { excluded.push({ ...base, reason: 'DIFFERENT_RULE', detail: dec.ruleId }); continue; }
  if (dec.ruleVersion !== inc.affectedRuleVersion) { excluded.push({ ...base, reason: 'RULE_VERSION_MISMATCH', detail: dec.ruleVersion + ' (incident affects ' + inc.affectedRuleVersion + ')' }); continue; }
  const t = ts(dec.decidedAt);
  if (t === null) { candidates.push({ ...base, bucket: 'UNCERTAIN', scopeGaps: ['MISSING_DECIDED_AT'] }); continue; }
  if (t < start || t >= end) {
    const shOut = resolveShipment(dec, d, v);
    const inAffectedBatch = shOut.status === 'OK' && shOut.row.carrierId === inc.carrierId && inc.affectedBatchIds.includes(shOut.row.feedBatchId);
    excluded.push({ ...base, reason: 'OUTSIDE_INCIDENT_WINDOW', detail: 'decidedAt ' + dec.decidedAt + (t < start ? ' is before ' + inc.startAt : ' is at or after ' + inc.endAt + ' (end is exclusive)') + (inAffectedBatch ? '. Its shipment is in an affected batch: check whether the incident window is right' : ''), boundaryReview: inAffectedBatch });
    continue;
  }
  const sh = resolveShipment(dec, d, v);
  if (sh.status !== 'OK') { candidates.push({ ...base, bucket: 'UNCERTAIN', scopeGaps: [sh.status] }); continue; }
  const row = sh.row, gaps = [];
  if (row.carrierId == null) gaps.push('MISSING_CARRIER');
  else if (row.carrierId !== inc.carrierId) { excluded.push({ ...base, reason: 'DIFFERENT_CARRIER', detail: row.carrierId }); continue; }
  if (inc.feedScope != null) {
    if (row.feedScope == null) gaps.push('MISSING_FEED_SCOPE');
    else if (row.feedScope !== inc.feedScope) { excluded.push({ ...base, reason: 'DIFFERENT_FEED_SCOPE', detail: row.feedScope }); continue; }
  }
  if (row.feedBatchId == null) gaps.push('MISSING_BATCH_LINK');
  else if (!inc.affectedBatchIds.includes(row.feedBatchId)) { excluded.push({ ...base, reason: 'BATCH_NOT_AFFECTED', detail: row.feedBatchId }); continue; }
  candidates.push({ ...base, bucket: gaps.length ? 'UNCERTAIN' : 'IN_SCOPE', scopeGaps: gaps });
}
// Decisions whose rows conflict cannot be scoped; keep plausible ones as uncertain rather than dropping them.
for (const c of v.conflicts.filter(c => c.table === 'enforcementDecisions')) {
  if (c.versions.some(x => x.ruleId === inc.affectedRuleId)) candidates.push({ decisionId: c.id, sellerId: c.versions[0].sellerId, orderId: c.versions[0].orderId, bucket: 'UNCERTAIN', scopeGaps: ['SOURCE_CONFLICT'] });
  else excluded.push({ decisionId: c.id, sellerId: c.versions[0].sellerId, orderId: c.versions[0].orderId, reason: 'DIFFERENT_RULE', detail: 'all conflicting versions use another rule' });
}
candidates.sort((a, b) => cmp(a.decisionId, b.decisionId));
excluded.sort((a, b) => cmp(a.decisionId, b.decisionId));
const excludedCounts = {};
excluded.forEach(x => { excludedCounts[x.reason] = (excludedCounts[x.reason] || 0) + 1; });
if (!candidates.some(c => c.decisionId === state.seed.decisionId)) state.validation.warnings.push({ code: 'SEED_NOT_IN_SCOPE', path: 'seed', message: 'seed decision was not returned by the scope search' });
state.scope = { incidentId: inc.incidentId, ruleId: inc.affectedRuleId, ruleVersion: inc.affectedRuleVersion, carrierId: inc.carrierId, feedScope: inc.feedScope, affectedBatchIds: inc.affectedBatchIds.slice().sort(cmp), window: { startAt: inc.startAt, endAt: inc.endAt, semantics: 'decidedAt in [startAt, endAt): start inclusive, end exclusive' }, searchedSource: 'enforcementDecisions', joinKeys: 'decision.orderId + decision.sellerId -> shipmentEvidence (preferring decision.signalConsumed.evidenceId); batch membership by feedBatchId', decisionsSearched: decisions.length };
state.candidates = candidates;
state.excluded = excluded;
state.excludedCounts = excludedCounts;
state.status = 'CANDIDATES_FOUND';
return [{ json: state }];
