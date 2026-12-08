// Volume test: runs the exact workflow Code-node strings (Validate → Assertions excluded) on synthetic enforcement histories.
const fs = require('fs'), path = require('path');
const wf = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', 'appeal-to-impact-review.workflow.json'), 'utf8'));
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures.json'), 'utf8'));
const byName = Object.fromEntries(wf.nodes.map(n => [n.name, n]));
const chain = ['Validate Inputs', 'Qualify Seed Appeal', 'Find Candidate Decisions', 'Reconstruct Evidence and Classify', 'Build Review Packet'];
const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
const start = Date.parse('2026-09-07T06:00:00Z');
for (const N of [1000, 10000, 100000]) {
  const data = JSON.parse(JSON.stringify(fx.base));
  for (let i = 0; i < N; i++) {
    const dId = 'DEC-V' + i, oId = 'ORD-V' + i, sId = 'SEL-V' + (i % Math.ceil(N / 3)), eId = 'EV-SHIP-V' + i;
    const decided = start + (i % 60) * 3600000;               // spreads across and beyond the 48h window
    const onTime = i % 4 !== 0, batch = i % 5 === 0 ? 'AL-20260906-C' : (i % 2 ? 'AL-20260907-A' : 'AL-20260907-B');
    data.enforcementDecisions.push({ decisionId: dId, sellerId: sId, orderId: oId, decidedAt: iso(decided), ruleId: 'LATE_SHIPMENT', ruleVersion: i % 17 === 0 ? 'v2' : 'v3', scope: 'SELLER_ACCOUNT_SUSPENSION',
      signalConsumed: { signal: 'CARRIER_FIRST_SCAN', evidenceId: eId, observedValue: 'NO_SCAN_VISIBLE' },
      grounds: [{ groundId: 'GR-V' + i, type: 'NO_VISIBLE_SHIP_SCAN_BY_DEADLINE', usesSignal: 'CARRIER_FIRST_SCAN', sufficientAlone: true, knownAt: iso(decided), evidenceIds: [eId] }] });
    data.enforcementStates.push({ decisionId: dId, state: 'ACTIVE', changedAt: iso(decided), changeReason: 'ORIGINAL_DECISION' });
    data.shipmentEvidence.push({ evidenceId: eId, orderId: oId, sellerId: sId, carrierId: 'CARR-ALPHA', feedScope: 'ALPHA-UK-TRACKING', feedBatchId: batch,
      shipmentDeadline: iso(decided - 7200000), scanAt: iso(decided - (onTime ? 10800000 : 0) + (onTime ? 0 : 3600000)), platformVisibleAt: iso(decided + 30 * 3600000), source: 'carrier_tracking_feed' });
  }
  let item = { status: 'LOADED', config: { scenario: 'main', appealId: 'APL-1001', fixtureVersion: 'volume' }, data };
  const times = {}; const t0 = Date.now();
  for (const n of chain) { const t = Date.now(); item = new Function('$input', byName[n].parameters.jsCode)({ first: () => ({ json: item }) })[0].json; times[n] = Date.now() - t; }
  const p = item.packet, mem = Math.round(process.memoryUsage().heapUsed / 1048576);
  console.log(JSON.stringify({ decisions: N + 12, totalMs: Date.now() - t0, stageMs: times, status: p.status, candidates: p.summary.candidateDecisions, excluded: p.summary.excludedDecisions, byOutcome: p.summary.byOutcome, packetMB: +(JSON.stringify(p).length / 1048576).toFixed(1), heapMB: mem }));
}
