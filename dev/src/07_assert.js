// Run Fixture Assertions: compares the packet with hand-written ground truth by decision ID and reason. Read-only.
const EXPECTED = __EXPECTED__;
const out = clone($input.first().json);
const p = out.packet;
const scenario = p.scenario;
const results = [];
const check = (name, pass, expected, actual) => results.push({ name, pass: !!pass, expected, actual });
const exp = EXPECTED.scenarios[scenario];
const md = p.reportMarkdown || '';
const seedOverridden = p.seedOverridden === true;
if (!exp || seedOverridden) {
  check('ground truth available for this run', false, 'a fixture scenario with its default seed', seedOverridden ? 'seed was overridden; no ground truth' : 'unknown scenario ' + scenario);
} else {
  check('status', p.status === exp.status, exp.status, p.status);
  if (exp.statusReason) check('statusReason', p.statusReason === exp.statusReason, exp.statusReason, p.statusReason);
  const actualIds = p.decisions.map(x => x.decisionId).sort(cmp), expectedIds = Object.keys(exp.decisions).sort(cmp);
  check('candidate decision set (no extras, none missing)', canon(actualIds) === canon(expectedIds), expectedIds, actualIds);
  for (const [id, e] of Object.entries(exp.decisions).sort((a, b) => cmp(a[0], b[0]))) {
    const a = p.decisions.find(x => x.decisionId === id);
    if (!a) { check(id + ' present', false, e, null); continue; }
    for (const f of ['classification', 'reasonCode', 'queueStatus', 'role', 'appealStatus', 'reportStatus']) if (e[f] !== undefined) check(id + '.' + f, a[f] === e[f], e[f], a[f]);
    if (e.otherActiveRestrictionIds) { const got = a.otherActiveRestrictions.map(x => x.decisionId).sort(cmp); check(id + '.otherActiveRestrictions', canon(got) === canon(e.otherActiveRestrictionIds), e.otherActiveRestrictionIds, got); }
    if (e.laterMaterialFactGroundIds) { const got = a.laterMaterialFacts.map(x => x.groundId).sort(cmp); check(id + '.laterMaterialFacts (not used as justification)', canon(got) === canon(e.laterMaterialFactGroundIds), e.laterMaterialFactGroundIds, got); }
  }
  const actualEx = {}; p.excluded.forEach(x => { actualEx[x.decisionId] = x.reason; });
  check('excluded decisions and reasons', canon(actualEx) === canon(exp.excluded), exp.excluded, actualEx);
  for (const [k, val] of Object.entries(exp.summary || {})) check('summary.' + k, p.summary && canon(p.summary[k]) === canon(val), val, p.summary ? p.summary[k] : null);
  for (const code of exp.errorCodesInclude || []) check('validation error ' + code, p.validation.errors.some(e => e.code === code), code, p.validation.errors.map(e => e.code));
  for (const s of exp.reportMustContain || []) check('report contains "' + s + '"', md.includes(s), s, md.includes(s));
  for (const s of exp.reportMustNotContain || []) check('report omits "' + s + '"', !md.includes(s), 'absent', md.includes(s) ? 'present' : 'absent');
}
const G = EXPECTED.globalInvariants;
for (const s of G.reportMustContain) check('invariant: report contains "' + s + '"', md.includes(s), s, md.includes(s));
for (const s of G.reportMustNotContain) check('invariant: report omits "' + s + '"', !md.toLowerCase().includes(s.toLowerCase()), 'absent', md.toLowerCase().includes(s.toLowerCase()) ? 'present' : 'absent');
check('invariant: no actions taken', Array.isArray(p.actionsTaken) && p.actionsTaken.length === 0, [], p.actionsTaken);
check('invariant: no duplicate decision rows in packet', new Set(p.decisions.map(x => x.decisionId)).size === p.decisions.length, 'unique', p.decisions.length);
const failed = results.filter(r => !r.pass);
out.assertions = { scenario, total: results.length, passed: results.length - failed.length, failed: failed.length, allPassed: failed.length === 0, failures: failed, results };
return [{ json: out }];
