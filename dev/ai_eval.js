// Held-out comparison for the optional AI step. Needs a running Ollama (or any server speaking Ollama's /api/chat).
// Usage: OLLAMA_URL=http://localhost:11434 MODEL=qwen2.5:7b-instruct node ai_eval.js
// Scores accepted facts against hand-written held-out labels: found, missed, falsely attributed. Reviewer time is measured by hand (see README).
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const NOTES = JSON.parse(src('ai_notes.json'));
const verifyExtraction = new Function(src('ai_verify.js') + '\nreturn verifyExtraction;')();
const prepare = new Function('$input', src('ai_prepare.js').replace('__AI_NOTES__', JSON.stringify(NOTES)));
(async () => {
  const url = process.env.OLLAMA_URL || 'http://localhost:11434', model = process.env.MODEL || 'qwen2.5:7b-instruct';
  const prep = prepare({ first: () => ({ json: { ollamaUrl: url, model, split: 'heldout' } }) })[0].json;
  const t0 = Date.now();
  const res = await fetch(prep.ollamaUrl + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(prep.requestBody) });
  const body = await res.json();
  const latencyMs = Date.now() - t0;
  let parsed; try { parsed = JSON.parse(body.message.content); } catch (e) { console.log(JSON.stringify({ modelStatus: 'MODEL_OUTPUT_UNPARSEABLE', latencyMs })); process.exit(2); }
  const { accepted, rejected } = verifyExtraction(parsed, prep.notes, prep.allowedFactTypes);
  const overlap = (a, b) => a.includes(b) || b.includes(a);
  const labels = NOTES.heldoutLabels;
  const found = labels.filter(l => accepted.some(f => f.recordId === l.recordId && f.factType === l.factType && overlap(f.span, l.span)));
  const missed = labels.filter(l => !found.includes(l));
  const falselyAttributed = accepted.filter(f => !labels.some(l => l.recordId === f.recordId && l.factType === f.factType && overlap(f.span, l.span)));
  const rejectedByReason = {}; rejected.forEach(r => { rejectedByReason[r.reason] = (rejectedByReason[r.reason] || 0) + 1; });
  const result = { model: body.model || model, latencyMs, labels: labels.length, found: found.length, missed: missed.map(l => l.recordId + ':' + l.factType), falselyAttributed: falselyAttributed.map(f => f.recordId + ':' + f.factType + ' "' + f.span + '"'), rejectedByReason,
    verdict: falselyAttributed.length > 0 ? 'KEEP AI OUT: it attributed facts the labels do not support' : found.length < labels.length ? 'KEEP AI OUT unless reviewer timing shows a clear saving: it missed labelled facts' : 'Candidate for a timed reviewer trial' };
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.log(JSON.stringify({ modelStatus: 'MODEL_CALL_FAILED', error: String(e.message || e) })); process.exit(2); });
