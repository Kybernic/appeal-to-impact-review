// Load Demo Inputs: builds the selected scenario from the embedded synthetic fixture. No files, no network.
const FIXTURES = __FIXTURES__;
const input = $input.first().json || {};
const scenario = String(input.scenario || 'main').trim();
const sc = FIXTURES.scenarios[scenario];
const config = { scenario, fixtureVersion: FIXTURES.fixtureVersion, availableScenarios: Object.keys(FIXTURES.scenarios).sort(cmp) };
if (!sc) {
  return [{ json: { status: 'BLOCKED_INVALID_INPUT', statusReason: 'UNKNOWN_SCENARIO', config: { ...config, appealId: input.appealId || null },
    validation: { errors: [{ code: 'UNKNOWN_SCENARIO', path: 'Demo Input.scenario', message: 'Scenario "' + scenario + '" is not in the fixture. Use one of: ' + config.availableScenarios.join(', ') }], warnings: [], duplicatesRemoved: [], conflicts: [] }, data: {} } }];
}
const data = clone(FIXTURES.base);
for (const [table, ids] of Object.entries(sc.remove || {})) data[table] = data[table].filter(r => !ids.includes(r[TABLE_KEYS[table]]));
for (const [table, rows] of Object.entries(sc.add || {})) data[table] = (data[table] || []).concat(clone(rows));
for (const m of sc.replaceManifests || []) data.manifests = data.manifests.filter(x => x.source !== m.source).concat([clone(m)]);
const override = input.appealId == null ? '' : String(input.appealId).trim();
const appealId = override || sc.seedAppealId;
return [{ json: { status: 'LOADED', config: { ...config, scenarioDescription: sc.description, defaultSeedAppealId: sc.seedAppealId, appealId, seedOverridden: override !== '' && override !== sc.seedAppealId }, data } }];
