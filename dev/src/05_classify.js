// Reconstruct Evidence and Classify: per decision, separates what was knowable at decidedAt from what arrived later.
// Removes the faulty carrier signal and asks whether a sufficient independent ground KNOWN AT THE TIME remains.
const state = clone($input.first().json);
if (isTerminal(state)) return [{ json: state }];
const d = state.data, v = state.validation, inc = state.incident;
const manifest = s => d.manifests.find(m => m.source === s) || null;
const appealsComplete = (manifest('appeals') || {}).status === 'complete';
const reportsComplete = (manifest('reports') || {}).status === 'complete';
const docById = new Map(d.evidenceDocuments.map(x => [x.evidenceId, x]));
const results = [];
const IX = indexOf(d);
for (const c of state.candidates) {
  const dec = IX.decisionById.get(c.decisionId) || null;
  const st = IX.stateByDecision.get(c.decisionId) || null;
  const isSeed = c.decisionId === state.seed.decisionId;
  const r = { decisionId: c.decisionId, sellerId: c.sellerId, orderId: c.orderId, role: isSeed ? 'SEED' : 'DISCOVERED', bucket: c.bucket,
    currentState: st ? st.state : 'UNKNOWN', currentStateChangedAt: st ? st.changedAt : null, decidedAt: dec ? dec.decidedAt : null, scope: dec ? dec.scope : null,
    gaps: c.scopeGaps.slice(), evidenceAtDecision: [], evidenceAfterDecision: [], laterMaterialFacts: [], secondarySignals: [], uncertainties: [] };
  const sh = dec ? resolveShipment(dec, d, v) : { status: 'SOURCE_CONFLICT' };
  const row = sh.status === 'OK' ? sh.row : null;
  const tDec = dec ? ts(dec.decidedAt) : null;
  const place = (item, at) => { const t = ts(at); (t !== null && tDec !== null && t <= tDec ? r.evidenceAtDecision : r.evidenceAfterDecision).push(item); };
  if (row) {
    r.shipment = { evidenceId: row.evidenceId, carrierId: row.carrierId, feedScope: row.feedScope, feedBatchId: row.feedBatchId, shipmentDeadline: row.shipmentDeadline, scanAt: row.scanAt, platformVisibleAt: row.platformVisibleAt, source: row.source };
    if (row.scanAt == null) r.gaps.push('MISSING_SCAN_AT');
    if (row.platformVisibleAt == null) r.gaps.push('MISSING_PLATFORM_VISIBLE_AT');
    if (row.shipmentDeadline == null) r.gaps.push('MISSING_SHIPMENT_DEADLINE');
    if (row.platformVisibleAt) place({ evidenceId: row.evidenceId, fact: 'carrier scan (scanned ' + (row.scanAt || 'unknown') + ') became visible to the platform', at: row.platformVisibleAt }, row.platformVisibleAt);
  } else if (sh.status === 'SOURCE_CONFLICT' && sh.versions) {
    r.conflictingRows = sh.versions.map(x => ({ evidenceId: x.evidenceId, scanAt: x.scanAt, platformVisibleAt: x.platformVisibleAt, source: x.source }));
  }
  if (r.gaps.length && !r.gaps.includes(sh.status) && sh.status !== 'OK') r.gaps.unshift(sh.status);
  r.gaps = [...new Set(r.gaps)];
  // Grounds: split into the carrier ground, independent grounds known in time, later facts and secondary signals.
  const grounds = dec ? dec.grounds.slice().sort((a, b) => cmp(a.groundId, b.groundId)) : [];
  const independentInTime = [], unverifiedIndependent = [];
  for (const g of grounds) {
    const tk = ts(g.knownAt);
    if (g.usesSignal === CARRIER_SIGNAL) continue;
    if (!g.sufficientAlone) { r.secondarySignals.push({ groundId: g.groundId, type: g.type, knownAt: g.knownAt, note: 'secondary signal, not sufficient on its own' }); continue; }
    if (tk === null || tDec === null || tk > tDec) { r.laterMaterialFacts.push({ groundId: g.groundId, type: g.type, knownAt: g.knownAt, evidenceIds: g.evidenceIds, note: 'known after the decision; not used to justify the original decision' }); continue; }
    const docsOk = g.evidenceIds.length > 0 && g.evidenceIds.every(e => docById.has(e) && ts(docById.get(e).createdAt) <= tDec);
    (docsOk ? independentInTime : unverifiedIndependent).push({ groundId: g.groundId, type: g.type, knownAt: g.knownAt, evidenceIds: g.evidenceIds });
  }
  independentInTime.forEach(g => place({ evidenceId: g.evidenceIds.join(','), fact: 'independent ground ' + g.type, at: g.knownAt }, g.knownAt));
  r.laterMaterialFacts.forEach(g => place({ evidenceId: g.evidenceIds.join(','), fact: 'later ground ' + g.type, at: g.knownAt }, g.knownAt));
  // Enrichment only: linked reports and review notes. Free text is untrusted and is never interpreted.
  const linked = (t) => [...new Set((t === 'reports' ? [IX.reportsByDecision, IX.reportsByOrder] : [IX.notesByDecision, IX.notesByOrder]).flatMap((m, i) => m.get(i === 0 ? c.decisionId : c.orderId) || []))].sort((a, b) => cmp(a.recordId, b.recordId))
    .map(x => ({ recordId: x.recordId, source: x.source, createdAt: x.createdAt, timing: ts(x.createdAt) <= tDec ? 'BEFORE_OR_AT_DECISION' : 'AFTER_DECISION', textExcerpt_untrusted: excerpt(x.text) }));
  r.linkedReports = linked('reports'); r.linkedReviewNotes = linked('reviewNotes');
  r.reportStatus = r.linkedReports.length ? 'LINKED_REPORTS_IN_EXPORT' : (reportsComplete ? 'NO_LINKED_REPORT_IN_EXPORT' : 'NO_LINKED_REPORT_IN_PARTIAL_EXPORT');
  const appeals = (IX.appealsByDecision.get(c.decisionId) || []).slice().sort((a, b) => cmp(a.appealId, b.appealId));
  r.appeals = appeals.map(a => ({ appealId: a.appealId, outcome: a.outcome, resolvedAt: a.resolvedAt, reasonCode: a.reasonCode }));
  r.appealStatus = appeals.length ? 'APPEAL_ON_RECORD' : (appealsComplete ? 'NO_APPEAL_IN_COMPLETE_EXPORT' : 'UNKNOWN_APPEALS_EXPORT_PARTIAL');
  // Seller view: every decision for this seller in the export, with current state.
  const sellerDecisions = (IX.decisionsBySeller.get(c.sellerId) || []).map(x => { const s = IX.stateByDecision.get(x.decisionId); return { decisionId: x.decisionId, ruleId: x.ruleId, ruleVersion: x.ruleVersion, scope: x.scope, currentState: s ? s.state : 'UNKNOWN' }; }).sort((a, b) => cmp(a.decisionId, b.decisionId));
  r.otherActiveRestrictions = sellerDecisions.filter(x => x.decisionId !== c.decisionId && x.currentState === 'ACTIVE');
  // Classification
  const T = row ? { dl: ts(row.shipmentDeadline), scan: ts(row.scanAt), vis: ts(row.platformVisibleAt) } : {};
  const consumed = !!(dec && dec.signalConsumed && dec.signalConsumed.signal === CARRIER_SIGNAL && dec.signalConsumed.observedValue === 'NO_SCAN_VISIBLE');
  let cls, reason;
  if (c.bucket === 'IN_SCOPE' && row && T.scan !== null && T.dl !== null && T.scan > T.dl) { cls = 'NO_MATCHING_ERROR'; reason = 'SCAN_AFTER_DEADLINE'; }
  else if (c.bucket !== 'IN_SCOPE' || r.gaps.length) { cls = 'INSUFFICIENT_EVIDENCE'; reason = r.gaps[0] || 'SCOPE_UNCERTAIN'; }
  else if (!consumed) { cls = 'NO_MATCHING_ERROR'; reason = 'CARRIER_SIGNAL_NOT_CONSUMED'; }
  else if (T.vis <= tDec) { cls = 'INSUFFICIENT_EVIDENCE'; reason = 'SIGNAL_CONTRADICTION'; }
  else if (T.scan > tDec) { cls = 'INSUFFICIENT_EVIDENCE'; reason = 'SCAN_AFTER_DECISION_BEFORE_DEADLINE'; }
  else if (unverifiedIndependent.length && !independentInTime.length) { cls = 'INSUFFICIENT_EVIDENCE'; reason = 'INDEPENDENT_GROUND_UNVERIFIED'; }
  else if (independentInTime.length) { cls = 'SEPARATE_GROUND_REMAINS'; reason = 'INDEPENDENT_GROUND_KNOWN_BEFORE_DECISION'; }
  else { cls = 'REVIEW_FOR_REVERSAL'; reason = 'ON_TIME_SCAN_NOT_VISIBLE_AT_DECISION'; }
  r.classification = cls; r.reasonCode = reason;
  r.independentGroundsAtDecision = independentInTime;
  r.queueStatus = isSeed ? 'SEED' : r.currentState === 'RESTORED' ? 'ALREADY_RESTORED' : cls === 'REVIEW_FOR_REVERSAL' ? 'PENDING_REVERSAL_REVIEW' : cls === 'INSUFFICIENT_EVIDENCE' ? 'NEEDS_DATA' : 'NOT_QUEUED';
  // Plain-English rationale and next human check
  const s = r.shipment || {};
  if (reason === 'ON_TIME_SCAN_NOT_VISIBLE_AT_DECISION') r.rationale = 'Parcel scanned at ' + s.scanAt + ', before the ' + s.shipmentDeadline + ' deadline, in affected batch ' + s.feedBatchId + '. The platform could not see the scan until ' + s.platformVisibleAt + ', after the rule ran at ' + r.decidedAt + '. With the faulty carrier signal removed, no sufficient independent ground known at the time remains.';
  else if (reason === 'INDEPENDENT_GROUND_KNOWN_BEFORE_DECISION') r.rationale = 'Same defect: on-time scan at ' + s.scanAt + ' was invisible until ' + s.platformVisibleAt + '. But ' + independentInTime.map(g => g.type + ' (known ' + g.knownAt + ', evidence ' + g.evidenceIds.join(', ') + ')').join('; ') + ' was documented before the decision at ' + r.decidedAt + ' and is sufficient on its own.';
  else if (reason === 'SCAN_AFTER_DEADLINE') r.rationale = 'First carrier scan at ' + s.scanAt + ' is after the ' + s.shipmentDeadline + ' deadline. The order was late regardless of the feed delay, so the incident did not cause this decision.';
  else if (reason === 'CARRIER_SIGNAL_NOT_CONSUMED') r.rationale = 'The decision did not consume the carrier first-scan signal, so the feed delay could not have caused it.';
  else r.rationale = 'Cannot decide from the supplied exports: ' + r.gaps.concat(reason).filter((x, i, a) => a.indexOf(x) === i).join(', ') + '. Missing data is not treated as evidence of innocence or of fault.';
  r.nextHumanCheck = {
    REVIEW_FOR_REVERSAL: r.queueStatus === 'ALREADY_RESTORED' || isSeed ? 'None for reversal (already restored). Confirm the restoration record.' : 'Confirm the carrier scan in the carrier\'s own record, then decide on reversal through the normal process.',
    SEPARATE_GROUND_REMAINS: 'Confirm the independent ground was valid at ' + r.decidedAt + '. Consider correcting the stated reason on the decision record.',
    NO_MATCHING_ERROR: 'Spot-check the late scan against the carrier record. No reversal action indicated.',
    INSUFFICIENT_EVIDENCE: 'Obtain the missing data (' + r.gaps.concat(reason).filter((x, i, a) => a.indexOf(x) === i).join(', ') + ') before any decision.'
  }[cls];
  if (r.otherActiveRestrictions.length) r.uncertainties.push('Seller has other active restriction(s): ' + r.otherActiveRestrictions.map(x => x.decisionId + ' (' + x.ruleId + ' ' + x.ruleVersion + ', ' + x.scope + ')').join(', ') + '. Reversing this decision alone would not lift those.');
  if (r.laterMaterialFacts.length) r.uncertainties.push('Later fact(s) ' + r.laterMaterialFacts.map(g => g.type + ' at ' + g.knownAt).join(', ') + ' arrived after the decision. They do not justify the original decision; route separately if relevant.');
  if (r.secondarySignals.length) r.uncertainties.push('Secondary signal(s) present but not sufficient alone: ' + r.secondarySignals.map(g => g.type).join(', ') + '.');
  if (r.appealStatus === 'UNKNOWN_APPEALS_EXPORT_PARTIAL') r.uncertainties.push('Appeals export is partial; whether this seller appealed is unknown.');
  if (cls === 'REVIEW_FOR_REVERSAL' && !isSeed) r.uncertainties.push('Carrier timestamps come from the platform feed export; not yet checked against the carrier\'s system of record.');
  if (r.linkedReports.some(x => /ignore|instruction|system:/i.test(x.textExcerpt_untrusted || ''))) r.uncertainties.push('A linked report contains instruction-like text. It was treated as data and had no effect on classification.');
  r.evidenceRefs = [];
  if (row) [['shipmentDeadline', row.shipmentDeadline], ['scanAt', row.scanAt], ['platformVisibleAt', row.platformVisibleAt]].forEach(([f, at]) => r.evidenceRefs.push({ evidenceId: row.evidenceId, field: f, at }));
  r.evidenceRefs.push({ evidenceId: c.decisionId, field: 'decidedAt', at: r.decidedAt });
  r.evidenceRefs.push({ evidenceId: inc.incidentId, field: 'incidentWindow', at: inc.startAt + '/' + inc.endAt });
  results.push(r);
}
state.classifications = results.sort((a, b) => cmp(a.decisionId, b.decisionId));
state.status = 'CLASSIFIED';
return [{ json: state }];
