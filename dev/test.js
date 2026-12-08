// Code-level test runner: executes the EXACT jsCode strings from the generated workflow JSON, in connection order,
// for every scenario. Also checks determinism and that no node can write externally. This is not an n8n execution.
const fs = require('fs'), path = require('path');
const wf = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', 'appeal-to-impact-review.workflow.json'), 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures.json'), 'utf8'));
const byName = Object.fromEntries(wf.nodes.map(n => [n.name, n]));
const chain = []; let cur = 'Run demo';
while (cur) { chain.push(cur); const c = wf.connections[cur]; cur = c ? c.main[0][0].node : null; }
const codeNodes = chain.filter(n => byName[n].type === 'n8n-nodes-base.code');
function run(scenario, appealId) {
  let item = { scenario, appealId: appealId || '' };
  for (const n of codeNodes) {
    const fn = new Function('$input', byName[n].parameters.jsCode);
    const res = fn({ first: () => ({ json: item }), all: () => [{ json: item }] });
    if (!Array.isArray(res) || res.length !== 1) throw new Error(n + ' must return exactly one item');
    item = res[0].json;
  }
  return item;
}
const canon = v => JSON.stringify(v, Object.keys(JSON.parse(JSON.stringify(v))).sort());
let failures = 0; const summary = [];
for (const sc of Object.keys(fixtures.scenarios)) {
  const a = run(sc), b = run(sc);
  const det = JSON.stringify(a) === JSON.stringify(b);
  const as = a.assertions;
  if (!as.allPassed || !det) failures++;
  summary.push({ scenario: sc, status: a.packet.status, reason: a.packet.statusReason, assertions: as.passed + '/' + as.total, deterministic: det });
  as.failures.forEach(f => console.log('  FAIL', sc, f.name, 'expected', JSON.stringify(f.expected), 'got', JSON.stringify(f.actual)));
}
console.table(summary);
// Seed override path: custom appeal ID must still produce a report, and assertions must say there is no ground truth.
const ov = run('main', 'APL-1002');
const ovOk = ov.packet.status === 'REVIEW_PACKET_READY' && ov.packet.seed.decisionId === 'DEC-H1' && ov.assertions.failures.some(f => f.name === 'ground truth available for this run');
console.log('seed override APL-1002 ->', ov.packet.status, 'seed', ov.packet.seed && ov.packet.seed.decisionId, ovOk ? 'OK' : 'FAIL'); if (!ovOk) failures++;
const unk = run('no_such_scenario');
const unkOk = unk.packet.status === 'BLOCKED_INVALID_INPUT' && unk.packet.statusReason === 'UNKNOWN_SCENARIO';
console.log('unknown scenario ->', unk.packet.status, unk.packet.statusReason, unkOk ? 'OK' : 'FAIL'); if (!unkOk) failures++;
// Mutation tests: deliberately broken logic must make assertions fail (proves the tests can catch errors).
const MUTANTS = [
  ['end boundary made inclusive', 'Find Candidate Decisions', 't < start || t >= end', 't < start || t > end'],
  ['later evidence accepted as justification', 'Reconstruct Evidence and Classify', 'tk === null || tDec === null || tk > tDec', 'tk === null'],
  ['secondary signal treated as sufficient', 'Reconstruct Evidence and Classify', 'if (!g.sufficientAlone) {', 'if (false) {'],
  ['seller-specific appeal allowed to expand', 'Qualify Seed Appeal', 'if (!citesSharedFailure)', 'if (false)'],
  ['conflict resolved by picking a row', 'Validate Inputs', 'if (distinct.length > 1) conflicts.push', 'if (false) conflicts.push']
];
const MUT_SCEN = { 'end boundary made inclusive': 'main', 'later evidence accepted as justification': 'main', 'secondary signal treated as sufficient': 'main', 'seller-specific appeal allowed to expand': 'seller_specific_evidence', 'conflict resolved by picking a row': 'conflicting_rows' };
for (const [label, node, from, to] of MUTANTS) {
  const orig = byName[node].parameters.jsCode;
  if (!orig.includes(from)) { console.log('mutation', label, 'FAIL: pattern not found'); failures++; continue; }
  byName[node].parameters.jsCode = orig.replace(from, to);
  let caught; try { caught = !run(MUT_SCEN[label]).assertions.allPassed; } catch (e) { caught = true; }
  byName[node].parameters.jsCode = orig;
  console.log('mutation "' + label + '":', caught ? 'caught by assertions' : 'NOT CAUGHT'); if (!caught) failures++;
}
// Static side-effect test on the workflow file itself.
const ALLOWED = ['n8n-nodes-base.manualTrigger', 'n8n-nodes-base.set', 'n8n-nodes-base.code', 'n8n-nodes-base.stickyNote'];
const FORBIDDEN = [/\brequire\s*\(/, /\bfetch\s*\(/, /\$http/, /this\.helpers/, /XMLHttpRequest/, /\bprocess\.(env|exit|argv|binding|stdout)/, /\bimport\s*\(/, /child_process/, /\$env/, /getWorkflowStaticData/];
const staticFails = [];
if (wf.active !== false) staticFails.push('workflow must be inactive');
wf.nodes.forEach(n => {
  if (!ALLOWED.includes(n.type)) staticFails.push(n.name + ' uses disallowed node type ' + n.type);
  if (n.credentials) staticFails.push(n.name + ' has credentials');
  if (n.webhookId) staticFails.push(n.name + ' has a webhook');
  const code = n.parameters && n.parameters.jsCode;
  if (code) FORBIDDEN.forEach(re => { if (re.test(code)) staticFails.push(n.name + ' code matches ' + re); });
});
if (/TODO|\.\.\.\s*$/m.test(JSON.stringify(wf.nodes.map(n => n.name)))) staticFails.push('placeholder node names');
console.log('static no-side-effect test:', staticFails.length ? 'FAIL ' + staticFails.join('; ') : 'OK (' + wf.nodes.length + ' nodes, types: ' + [...new Set(wf.nodes.map(n => n.type))].join(', ') + ')');
if (staticFails.length) failures++;
fs.writeFileSync(path.join(__dirname, 'out', 'main-report.md'), run('main').packet.reportMarkdown);
fs.writeFileSync(path.join(__dirname, 'out', 'main-output.json'), JSON.stringify(run('main'), null, 2));
console.log(failures ? failures + ' FAILURE GROUP(S)' : 'ALL CODE-LEVEL TESTS PASSED');
process.exit(failures ? 1 : 0);
