// Generates appeal-to-impact-review.ai-extraction.workflow.json (separate, inactive, model node disabled by default).
const fs = require('fs'), path = require('path');
const dir = __dirname, src = f => fs.readFileSync(path.join(dir, 'src', f), 'utf8');
const notes = JSON.parse(src('ai_notes.json'));
const id = n => '7a1eA100-0000-4000-8000-' + String(n).padStart(12, '0');
const nodes = [
  { parameters: {}, id: id(1), name: 'Run AI experiment', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 300] },
  { parameters: { assignments: { assignments: [
      { id: id(101), name: 'ollamaUrl', value: 'http://localhost:11434', type: 'string' },
      { id: id(102), name: 'model', value: 'qwen2.5:7b-instruct', type: 'string' },
      { id: id(103), name: 'split', value: 'dev', type: 'string' } ] }, options: {} },
    id: id(2), name: 'AI Settings (edit me)', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [260, 300] },
  { parameters: { jsCode: src('ai_prepare.js').replace('__AI_NOTES__', JSON.stringify(notes)) }, id: id(3), name: 'Load Scoped Notes and Build Prompt', type: 'n8n-nodes-base.code', typeVersion: 2, position: [520, 300] },
  { parameters: { method: 'POST', url: '={{ $json.ollamaUrl }}/api/chat', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.requestBody) }}', options: { timeout: 180000 } },
    id: id(4), name: 'Call Local Model (Ollama)', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [780, 300], disabled: true, onError: 'continueRegularOutput' },
  { parameters: { jsCode: src('ai_verify.js') + '\n' + src('ai_check.js') }, id: id(5), name: 'Verify Extraction or Fall Back', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1040, 300] },
  { parameters: { content: '## Optional AI extraction (OFF by default)\nThe **Call Local Model** node is disabled, so a run returns `MODEL_DISABLED` and the rules-only result.\n\nTo try it: install Ollama, `ollama pull qwen2.5:7b-instruct`, enable the node, run.\n\nThe model only proposes facts from already-scoped notes. Code checks record IDs and exact spans. It cannot add candidates, decide cases or take actions. No credentials, local model only.', height: 300, width: 560, color: 3 },
    id: id(6), name: 'Note: AI experiment', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [480, -40] }
];
const chain = nodes.filter(n => n.type !== 'n8n-nodes-base.stickyNote').map(n => n.name);
const connections = {};
for (let i = 0; i < chain.length - 1; i++) connections[chain[i]] = { main: [[{ node: chain[i + 1], type: 'main', index: 0 }]] };
const wf = { name: 'Appeal to Impact Review: optional AI extraction (disabled)', nodes, connections, active: false, settings: { executionOrder: 'v1' }, pinData: {}, meta: { templateCredsSetupCompleted: true }, tags: [] };
fs.writeFileSync(path.join(dir, 'out', 'appeal-to-impact-review.ai-extraction.workflow.json'), JSON.stringify(wf, null, 2));
console.log('wrote AI workflow');
