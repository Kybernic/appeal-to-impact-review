// Build Review Packet: one item with structured JSON plus a Markdown report for a human investigator. Takes no action.
const state = clone($input.first().json);
const d = state.data || {}, v = state.validation || { errors: [], warnings: [], duplicatesRemoved: [], conflicts: [] };
const manifests = (d.manifests || []).slice().sort((a, b) => cmp(a.source, b.source));
const inc = state.incident || null;
const coverage = manifests.map(m => ({ source: m.source, status: m.status, coveredFrom: m.coveredFrom, coveredTo: m.coveredTo, extractedAt: m.extractedAt,
  coversIncidentWindow: inc ? ts(m.coveredFrom) <= ts(inc.startAt) && ts(m.coveredTo) >= ts(inc.endAt) : null }));
const asOf = manifests.map(m => m.extractedAt).filter(x => ts(x) !== null).sort(cmp).pop() || null;
const partialSources = coverage.filter(c => c.status !== 'complete' || c.coversIncidentWindow === false).map(c => c.source);
const cls = state.classifications || [];
const CLASSES = ['REVIEW_FOR_REVERSAL', 'SEPARATE_GROUND_REMAINS', 'NO_MATCHING_ERROR', 'INSUFFICIENT_EVIDENCE'];
const byOutcome = {}; CLASSES.forEach(k => { byOutcome[k] = cls.filter(c => c.classification === k).length; });
const discovered = cls.filter(c => c.role === 'DISCOVERED');
const uniq = a => [...new Set(a)].sort(cmp);
const pending = cls.filter(c => c.queueStatus === 'PENDING_REVERSAL_REVIEW');
const newlyFlagged = pending.filter(c => c.appealStatus !== 'APPEAL_ON_RECORD');
const summary = {
  candidateDecisions: cls.length, candidateSellers: uniq(cls.map(c => c.sellerId)).length,
  discoveredDecisions: discovered.length, discoveredSellers: uniq(discovered.map(c => c.sellerId)).length,
  byOutcome,
  pendingReversalReviewDecisions: pending.length, pendingReversalReviewSellers: uniq(pending.map(c => c.sellerId)).length,
  newlyFlaggedSellersWithoutKnownAppeal: uniq(newlyFlagged.map(c => c.sellerId)),
  alreadyRestoredDecisions: cls.filter(c => c.currentState === 'RESTORED').map(c => c.decisionId).sort(cmp),
  needsDataDecisions: cls.filter(c => c.queueStatus === 'NEEDS_DATA').map(c => c.decisionId).sort(cmp),
  excludedDecisions: (state.excluded || []).length, excludedCounts: state.excludedCounts || {},
  duplicatesRemoved: v.duplicatesRemoved.reduce((n, x) => n + x.removed, 0), sourceConflicts: v.conflicts.length
};
const dataGaps = [];
partialSources.forEach(s => dataGaps.push({ type: 'PARTIAL_COVERAGE', ref: s, note: s + ' export is partial or does not cover the incident window' }));
v.conflicts.forEach(c => dataGaps.push({ type: 'SOURCE_CONFLICT', ref: c.table + ':' + c.id, note: c.versions.length + ' different rows share this ID; none was chosen' }));
v.duplicatesRemoved.forEach(x => dataGaps.push({ type: 'DUPLICATE_REMOVED', ref: x.table + ':' + x.id, note: x.removed + ' identical duplicate row(s) removed' }));
v.warnings.filter(w => ['MISSING_EVIDENCE_RECORD', 'MISSING_CURRENT_STATE', 'SOURCE_WITHOUT_MANIFEST', 'SEED_NOT_IN_SCOPE', 'UNLINKED_ORDER'].includes(w.code)).forEach(w => dataGaps.push({ type: w.code, ref: w.path, note: w.message }));
cls.filter(c => c.gaps.length).forEach(c => dataGaps.push({ type: 'CASE_EVIDENCE_GAP', ref: c.decisionId, note: c.gaps.join(', ') }));
const packet = {
  product: 'Appeal to Impact Review (pilot)', mode: 'READ_ONLY_OFFLINE_FIXTURE', actionsTaken: [],
  claimScope: 'Findings are within the supplied exports only. Records outside those exports were not seen.',
  status: state.status === 'CLASSIFIED' ? 'REVIEW_PACKET_READY' : state.status, statusReason: state.statusReason || null, statusDetail: state.statusDetail || null,
  scenario: state.config && state.config.scenario, seedOverridden: !!(state.config && state.config.seedOverridden), seedAppealId: state.config && state.config.appealId, exportsAsOf: asOf,
  seed: state.seed || null, hypothesis: state.hypothesis || null, scope: state.scope || null, sourceCoverage: coverage,
  summary: state.status === 'CLASSIFIED' ? summary : null, decisions: cls, excluded: state.excluded || [], dataGaps,
  validation: { errors: v.errors, warnings: v.warnings }
};
// ---------- Markdown ----------
const L = [];
const tick = s => '`' + s + '`';
L.push('# Appeal to Impact Review: ' + (packet.seedAppealId || 'no seed'));
L.push('');
L.push('> Pilot on synthetic data. Read-only: this workflow took **no action** on any seller. Findings are **within the supplied exports**, as of ' + (asOf || 'unknown') + '.');
L.push('');
if (packet.status !== 'REVIEW_PACKET_READY') {
  L.push('## Result: ' + packet.status);
  L.push('');
  L.push('**Reason:** ' + tick(packet.statusReason || 'n/a') + (packet.statusDetail ? ', ' + packet.statusDetail : ''));
  L.push('');
  if (packet.status === 'BLOCKED_INVALID_INPUT') { L.push('### Input errors'); v.errors.forEach(e => L.push('- ' + tick(e.code) + ' at ' + tick(e.path) + ': ' + e.message)); L.push(''); }
  if (packet.seed) { L.push('**Seed:** appeal ' + tick(packet.seed.appealId) + ' (' + packet.seed.outcome + ', ' + packet.seed.reasonCode + ') on decision ' + tick(packet.seed.decisionId) + ' for seller ' + tick(packet.seed.sellerId) + '.'); L.push(''); }
  L.push('No wider search was run, and no candidate list was produced. Next step: a person resolves the reason above before any impact review.');
} else {
  const s = packet.seed, sc = packet.scope, S = summary;
  L.push('## 1. Seed');
  L.push('Appeal ' + tick(s.appealId) + ' **' + s.outcome + '** at ' + s.resolvedAt + ' (' + tick(s.reasonCode) + ') on decision ' + tick(s.decisionId) + ' (seller ' + tick(s.sellerId) + ', order ' + tick(s.orderId) + ', decided ' + s.decidedAt + '). Evidence: ' + s.evidenceIds.map(tick).join(', ') + '.');
  L.push('Seed shipment: scanned ' + s.shipment.scanAt + ', deadline ' + s.shipment.shipmentDeadline + ', visible to platform ' + s.shipment.platformVisibleAt + ', batch ' + tick(s.shipment.feedBatchId) + '.');
  L.push('');
  L.push('## 2. Failure hypothesis');
  L.push(packet.hypothesis);
  L.push('');
  L.push('## 3. Confirmed search scope');
  L.push('- Incident: ' + tick(sc.incidentId) + ' (confirmed)');
  L.push('- Rule: ' + tick(sc.ruleId + ' ' + sc.ruleVersion));
  L.push('- Carrier / feed: ' + tick(sc.carrierId) + ' / ' + tick(sc.feedScope) + ', batches ' + sc.affectedBatchIds.map(tick).join(', '));
  L.push('- Window: ' + sc.window.semantics + ', ' + sc.window.startAt + ' to ' + sc.window.endAt);
  L.push('- Searched: ' + sc.decisionsSearched + ' decisions in ' + tick(sc.searchedSource) + ' (enforcement history, not the appeals queue)');
  L.push('');
  L.push('## 4. Source coverage');
  if (partialSources.length) L.push('> **WARNING: partial coverage in ' + partialSources.join(', ') + '.** Counts below may be incomplete and appeal status is unknown where noted.');
  L.push('| Source | Status | Covered | Extracted | Covers incident window |');
  L.push('|---|---|---|---|---|');
  coverage.forEach(c => L.push('| ' + c.source + ' | ' + c.status + ' | ' + c.coveredFrom + ' to ' + c.coveredTo + ' | ' + c.extractedAt + ' | ' + (c.coversIncidentWindow ? 'yes' : 'NO') + ' |'));
  L.push('');
  L.push('## 5. Totals (within the supplied exports)');
  L.push('| Measure | Count |');
  L.push('|---|---|');
  L.push('| Candidate decisions (incl. seed) | ' + S.candidateDecisions + ' |');
  L.push('| Candidate sellers (unique) | ' + S.candidateSellers + ' |');
  CLASSES.forEach(k => L.push('| ' + k + ' | ' + byOutcome[k] + ' |'));
  L.push('| Pending reversal review: decisions / sellers | ' + S.pendingReversalReviewDecisions + ' / ' + S.pendingReversalReviewSellers + ' |');
  L.push('| Newly flagged sellers without a known appeal | ' + S.newlyFlaggedSellersWithoutKnownAppeal.length + (S.newlyFlaggedSellersWithoutKnownAppeal.length ? ' (' + S.newlyFlaggedSellersWithoutKnownAppeal.join(', ') + ')' : '') + ' |');
  L.push('| Already restored (not re-queued) | ' + S.alreadyRestoredDecisions.length + (S.alreadyRestoredDecisions.length ? ' (' + S.alreadyRestoredDecisions.join(', ') + ')' : '') + ' |');
  L.push('| Needs data | ' + S.needsDataDecisions.length + ' |');
  L.push('| Excluded decisions | ' + S.excludedDecisions + ' |');
  L.push('| Identical duplicates removed / source conflicts | ' + S.duplicatesRemoved + ' / ' + S.sourceConflicts + ' |');
  L.push('');
  L.push('## 6. Material data gaps');
  if (!dataGaps.length) L.push('None found in the supplied exports.');
  dataGaps.forEach(g => L.push('- ' + tick(g.type) + ' ' + g.ref + ': ' + g.note));
  L.push('');
  L.push('## 7. Decisions');
  cls.forEach(c => {
    L.push('### ' + c.decisionId + ': ' + c.classification + (c.role === 'SEED' ? ' (SEED)' : ''));
    L.push('- Seller ' + tick(c.sellerId) + ', order ' + tick(c.orderId) + ', decided ' + c.decidedAt + ', current state **' + c.currentState + '**, queue ' + tick(c.queueStatus));
    L.push('- Reason code: ' + tick(c.reasonCode));
    L.push('- Rationale: ' + c.rationale);
    L.push('- Appeal: ' + (c.appeals.length ? c.appeals.map(a => a.appealId + ' ' + a.outcome).join(', ') : tick(c.appealStatus)) + '. Reports: ' + tick(c.reportStatus));
    L.push('- Evidence: ' + c.evidenceRefs.map(e => e.evidenceId + '.' + e.field + '=' + (e.at || 'MISSING')).join('; '));
    if (c.conflictingRows) L.push('- Conflicting rows: ' + c.conflictingRows.map(x => x.source + ' scanAt=' + x.scanAt).join(' vs '));
    if (c.linkedReports.length || c.linkedReviewNotes.length) L.push('- Linked records (untrusted text, not acted on): ' + c.linkedReports.concat(c.linkedReviewNotes).map(x => x.recordId + ' [' + x.timing + '] "' + x.textExcerpt_untrusted + '"').join('; '));
    if (c.uncertainties.length) L.push('- Uncertain: ' + c.uncertainties.join(' '));
    L.push('- Next human check: ' + c.nextHumanCheck);
    L.push('');
  });
  L.push('## 8. Excluded decisions');
  if (!packet.excluded.length) L.push('None.');
  packet.excluded.forEach(x => L.push('- ' + tick(x.decisionId) + ' (seller ' + x.sellerId + '): ' + tick(x.reason) + ', ' + x.detail));
  L.push('');
  L.push('## 9. Limits');
  L.push('- Results hold only within the supplied exports; records outside them were not seen.');
  L.push('- Carrier timestamps are as exported by the platform feed and were not checked against the carrier.');
  L.push('- No seller was restored, suspended, contacted or scored. Every reversal is a human decision through the normal process.');
}
packet.reportMarkdown = L.join('\n');
return [{ json: { status: packet.status, packet } }];
