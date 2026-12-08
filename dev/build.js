// Generates appeal-to-impact-review.workflow.json from src/ stage files + fixtures + expected results.
const fs = require('fs'), path = require('path');
const dir = __dirname, src = f => fs.readFileSync(path.join(dir, 'src', f), 'utf8');
const common = src('common.js');
const fixtures = JSON.parse(fs.readFileSync(path.join(dir, 'fixtures.json'), 'utf8'));
const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected-results.json'), 'utf8'));
const stage = (file, extra) => { let code = src(file); for (const [k, v] of Object.entries(extra || {})) code = code.replace(k, v); return common + '\n' + code; };
const stages = [
  ['Load Demo Inputs', '01_load.js', { __FIXTURES__: JSON.stringify(fixtures) }],
  ['Validate Inputs', '02_validate.js'],
  ['Qualify Seed Appeal', '03_qualify.js'],
  ['Find Candidate Decisions', '04_find.js'],
  ['Reconstruct Evidence and Classify', '05_classify.js'],
  ['Build Review Packet', '06_packet.js'],
  ['Run Fixture Assertions', '07_assert.js', { __EXPECTED__: JSON.stringify({ scenarios: expected.scenarios, globalInvariants: expected.globalInvariants }) }]
];
const id = n => '7a1e0000-0000-4000-8000-' + String(n).padStart(12, '0');
const X0 = 0, DX = 260, Y = 300;
const nodes = [
  { parameters: {}, id: id(1), name: 'Run demo', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [X0, Y] },
  { parameters: { assignments: { assignments: [
      { id: id(101), name: 'scenario', value: 'main', type: 'string' },
      { id: id(102), name: 'appealId', value: '', type: 'string' } ] }, options: {} },
    id: id(2), name: 'Demo Input (edit me)', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [X0 + DX, Y] }
];
stages.forEach(([name, file, extra], i) => nodes.push({ parameters: { jsCode: stage(file, extra) }, id: id(10 + i), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: [X0 + DX * (i + 2), Y] }));
const scenarios = Object.keys(fixtures.scenarios).join(', ');
const notes = [
  ['Overview', '## Appeal to Impact Review (pilot)\nOne overturned appeal → is it a **shared failure**? → which other decisions in the same rule, version, window, carrier and batch may carry the same error → review packet for a human.\n\n**Read-only.** Built-in nodes only, no credentials, no network, no database. Synthetic data embedded. It never restores, suspends, contacts or scores a seller.', [X0 - 40, Y - 300], 620, 240, 4],
  ['Input', '### Edit here\n**scenario**: ' + scenarios + '\n\n**appealId**: leave blank to use the scenario\'s seed, or type one (assertions then report "no ground truth").', [X0 + DX - 40, Y + 140], 300, 260, 6],
  ['Stages', '### Stages\n1 Validate: types, refs, dedupe, conflicts\n2 Qualify: overturned + confirmed shared failure, exactly one incident\n3 Find: enforcement history by rule+version, [start,end), carrier, batch\n4 Classify: evidence at decidedAt vs later; remove faulty signal\n5 Packet: JSON + Markdown\n6 Assertions vs ground truth', [X0 + DX * 3 - 40, Y + 140], 520, 260, 7],
  ['Output', '### Output\nOpen **Run Fixture Assertions** → one item:\n`packet.reportMarkdown`, `packet.decisions`, `assertions.allPassed`, `assertions.failures`.', [X0 + DX * 7 - 40, Y + 140], 360, 200, 5]
];
notes.forEach(([n, content, pos, w, h, color], i) => nodes.push({ parameters: { content, height: h, width: w, color }, id: id(50 + i), name: 'Note: ' + n, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos }));
const chain = ['Run demo', 'Demo Input (edit me)'].concat(stages.map(s => s[0]));
const connections = {};
for (let i = 0; i < chain.length - 1; i++) connections[chain[i]] = { main: [[{ node: chain[i + 1], type: 'main', index: 0 }]] };
const wf = { name: 'Appeal to Impact Review (pilot, offline)', nodes, connections, active: false, settings: { executionOrder: 'v1' }, pinData: {}, meta: { templateCredsSetupCompleted: true }, tags: [] };
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
fs.writeFileSync(path.join(dir, 'out', 'appeal-to-impact-review.workflow.json'), JSON.stringify(wf, null, 2));
console.log('wrote workflow with', nodes.length, 'nodes');
