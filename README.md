# Appeal to Impact Review (pilot)

*An open-source Trust & Safety operations prototype by [Gaurav Shukla](https://www.linkedin.com/in/shukla-gaurav/), [Kybernic](https://kybernic.com). MIT licence.*

One seller wins an appeal. Was it a one-off, or did the same platform failure hit other sellers, including ones who never appealed or were never reported? This pilot checks whether the appeal shows a confirmed shared failure. If it does, it searches enforcement history for every decision that the same failure could have reached, re-checks each one against the evidence available at the time, and produces a review packet for a human investigator.

It is **read-only**. It never restores, suspends, contacts or scores a seller, and has no access to any live system. All data is synthetic (the fictional marketplace "Harbourline Market").

The design principle is **code decides, people act**. The core workflow uses no model at all. A separate, optional workflow tests whether a local open-source model can help reviewers read notes, and it is switched off by default.

---

## Repository contents

| File | What it is |
|---|---|
| `appeal-to-impact-review.workflow.json` | The pilot. One inactive workflow, built-in nodes only, no credentials, fixtures embedded. Runs on first click. |
| `fixtures.json` | The same synthetic data, exported for inspection: base dataset plus 9 named scenarios. |
| `expected-results.json` | Hand-written ground truth, by decision ID and reason code, plus the ground-truth table. |
| `expected-main-report.md` | The exact report the main demo produces. |
| `appeal-to-impact-review.ai-extraction.workflow.json` | Optional, separate AI experiment. Its model node is disabled by default. |
| `dev/` | Source for each node, build scripts, test runners, volume test, DuckDB scope query. |
| `LICENSE` | MIT |

---

## Import and run (2 minutes)

**Tested on n8n 1.123.103** (self-hosted, Node 22). It should also import on n8n 2.x, but it has not been tested there. 2.x replaced the active/inactive toggle with publish/unpublish, and this workflow never needs publishing because it runs manually.

**In the n8n editor**
1. Workflows → **Import from File** → `appeal-to-impact-review.workflow.json`.
2. Click **Execute workflow**. No credentials or setup needed.
3. Open the last node, **Run Fixture Assertions**. It outputs one item:
   - `packet.reportMarkdown`: the human report (copy it into any Markdown viewer)
   - `packet.decisions` / `packet.excluded`: the structured findings
   - `assertions.allPassed` (should be `true`) and `assertions.failures` (should be empty)

**From the command line**
```bash
n8n import:workflow --input=appeal-to-impact-review.workflow.json
n8n list:workflow                      # note the ID
n8n execute --id=<ID> --rawOutput > run.json
```
In `run.json`, look at `data.resultData.runData["Run Fixture Assertions"][0].data.main[0][0].json.assertions`.

## Changing the seed or scenario

Open **Demo Input (edit me)**, the second node.
- `scenario`: one of `main`, `denied_appeal`, `seller_specific_evidence`, `ambiguous_incident`, `zero_matches`, `conflicting_rows`, `partial_appeals_export`, `unresolved_seed`, `invalid_fixture`.
- `appealId`: leave blank to use the scenario's seed. If you type another ID (for example `APL-1002`, the second overturned appeal), the workflow runs normally, but the assertions report that no ground truth exists for that seed. That is expected.

## Two-minute demo script

1. **(15s) The problem.** "Seller A won an appeal: their parcel was scanned on time, but a carrier feed delay hid the scan, so the late-shipment rule suspended them. The appeal fixed one seller. Who else did the same failure hit?"
2. **(20s) The gate.** Show section 1–3 of the report. "It only searches because the appeal is overturned, cites the platform failure, and matches exactly one confirmed incident. Switch `scenario` to `seller_specific_evidence` or `ambiguous_incident` and it refuses to search on a guess."
3. **(30s) The finding.** Section 5: "Two sellers, B and G, are flagged for reversal review. Neither appealed, and B was never even reported. Today they would stay suspended."
4. **(30s) Why you can trust it.** Walk C, E and G1: "C had the same defect but a prohibited-item ground documented the day before, so it stays. E was really late. G1 has a counterfeit finding, but it arrived two days after the decision, so it can't justify it after the fact. And G's other suspension, G2, is still active, so reversing G1 doesn't free the account."
5. **(15s) Honesty about gaps.** "D is plausibly affected but missing its batch link, so it goes to 'needs data', not a guess. F1 sits exactly on the window edge, so it's excluded but flagged: check the incident window."
6. **(10s) Close.** "Nothing was restored or touched. A person decides every case. Run it twice and you get identical output."

---

## Node map

| # | Node | Job |
|---|---|---|
| 0 | Run demo | Manual trigger |
| 1 | Demo Input (edit me) | `scenario`, `appealId` |
| 2 | Load Demo Inputs | Builds the scenario from embedded fixtures |
| 3 | Validate Inputs | Types, IDs, references, timestamps. Removes identical duplicates (counted). Reports conflicting rows and never picks one. Blocks with typed errors, never a blank report. |
| 4 | Qualify Seed Appeal | Expands only if the appeal is overturned, cites a shared failure, matches exactly one confirmed incident on rule, version, carrier, feed, batch and time, and the seed's own timestamps show the defect |
| 5 | Find Candidate Decisions | Searches **enforcement history**, not the appeals queue. Buckets each decision as in scope, uncertain, or excluded with a reason. |
| 6 | Reconstruct Evidence and Classify | Separates evidence known at `decidedAt` from later evidence, removes the faulty carrier signal, and asks whether a sufficient independent ground known at the time remains |
| 7 | Build Review Packet | One item: structured JSON plus Markdown report |
| 8 | Run Fixture Assertions | Compares output with ground truth by decision ID and reason |

Every stage is a plain JavaScript Code node with no external packages, files, network, webhooks, schedules or databases. The same helper block sits at the top of each node, so each node can be read on its own.

## Join keys

- **Decision → shipment:** `decision.orderId` = `shipment.orderId`, preferring `decision.signalConsumed.evidenceId`, the evidence the rule actually read. `sellerId` must also match, but it is never used alone, because a seller can have several orders and decisions (seller G).
- **Batch membership:** `shipment.feedBatchId` ∈ `incident.affectedBatchIds`.
- **Time:** `decision.decidedAt` ∈ [`incident.startAt`, `incident.endAt`), so the start is inclusive and the end is exclusive. B sits exactly on the start and is included. F1 sits exactly on the end and is excluded.
- **Current state:** `enforcementStates.decisionId`, kept separate from the original decision.
- **Enrichment only:** reports and review notes join by `decisionId` or `orderId`. They never decide whether a decision is included.

## Four timestamps, kept apart

| Field | Meaning |
|---|---|
| `scanAt` | When the carrier scanned the parcel |
| `platformVisibleAt` | When the platform could first see that scan. During the incident this lagged by up to about 40 hours. |
| `decidedAt` | When the rule ran |
| `resolvedAt` | When the appeal was decided |

The defect pattern is `scanAt ≤ shipmentDeadline`, `scanAt ≤ decidedAt` and `platformVisibleAt > decidedAt`.

## Classification definitions

| Classification | Meaning | Queue |
|---|---|---|
| `REVIEW_FOR_REVERSAL` | The on-time scan was invisible when the rule ran, and once the faulty signal is removed, no sufficient independent ground known at the time remains. | `PENDING_REVERSAL_REVIEW`, or `ALREADY_RESTORED` / `SEED` |
| `SEPARATE_GROUND_REMAINS` | Same defect, but a ground that is sufficient on its own was documented before `decidedAt`. A secondary signal does not count, and neither does anything learned later. | `NOT_QUEUED` |
| `NO_MATCHING_ERROR` | In scope, but the parcel really was late, or the decision never used the carrier signal. | `NOT_QUEUED` |
| `INSUFFICIENT_EVIDENCE` | Plausibly in scope, but a decisive field is missing or the source rows conflict. Missing data is never read as innocence or as guilt. | `NEEDS_DATA` |

Appeal status is reported as `APPEAL_ON_RECORD`, `NO_APPEAL_IN_COMPLETE_EXPORT` or `UNKNOWN_APPEALS_EXPORT_PARTIAL`. The report never says that someone "never appealed".

## Main demo: ground truth

| Decision | Expected | Why |
|---|---|---|
| DEC-A1 (seed) | REVIEW_FOR_REVERSAL, `SEED` | On-time scan, invisible at decision time, already restored |
| DEC-B1 | REVIEW_FOR_REVERSAL, pending | No appeal or report. Decided exactly at the start boundary. Its secondary signal is not sufficient. |
| DEC-C1 | SEPARATE_GROUND_REMAINS | Prohibited item confirmed the day before. Its linked report contains an injected instruction that has no effect. |
| DEC-D1 | INSUFFICIENT_EVIDENCE | No batch link and no `platformVisibleAt` |
| DEC-E1 | NO_MATCHING_ERROR | Scanned 8h45m after the deadline |
| DEC-F1 / F2 | Excluded | Exactly at the end boundary (flagged for a window check) / rule v2 |
| DEC-G1 | REVIEW_FOR_REVERSAL, pending | Exposed. The counterfeit finding came after the decision and is not used. DEC-G2 remains active. |
| DEC-G2 | Excluded | Different carrier. Still active, so the account restriction remains. |
| DEC-H1 | REVIEW_FOR_REVERSAL, `ALREADY_RESTORED` | Second overturned case, not re-queued |
| DEC-K1 / L1 | Excluded | Different rule / batch not affected |

The fixture also includes one identical duplicate shipment row, which is removed and counted without changing any outcome. The full expected report is in `expected-main-report.md`.

---

## Verification

| Check | Result | How |
|---|---|---|
| JSON parses (all 4 JSON files) | ✅ ran | `JSON.parse` in the build and test scripts |
| Code-level assertions, 9 scenarios | ✅ ran: 58, 9, 9, 10, 19, 45, 43, 10 and 13 of 13 passed (216 total) | `dev/test.js` runs the **exact** `jsCode` strings taken from the workflow file |
| Mutation tests | ✅ ran: 5 of 5 caught | The logic was broken on purpose (inclusive end boundary, later evidence allowed as justification, secondary signal treated as sufficient, seller-specific appeal allowed to expand, conflict resolved by picking a row), and the assertions failed each time |
| Determinism | ✅ ran | Each scenario was run twice with identical output, and an n8n rerun of `main` also produced identical output |
| No external writes or actions | ✅ ran | A static test checks that the workflow is inactive, uses only the node types Manual Trigger, Set, Code and Sticky Note, has no credentials or webhooks, and that no code calls `require`, `fetch`, `$http`, `this.helpers`, `process.env`, `import()` or static data. `actionsTaken` is asserted empty in every scenario. |
| **n8n import** | ✅ ran on n8n 1.123.103 | `n8n import:workflow`, one copy per scenario |
| **n8n end-to-end execution** | ✅ ran, 9 of 9 scenarios | `n8n execute --id … --rawOutput`. All 9 nodes succeeded, one final item, all assertions passed, and output was byte-identical to the code-level run. |
| Node types and typeVersions | ✅ checked | Read from the installed `n8n-nodes-base` package: Code v2, Set v3.4, Manual Trigger v1, Sticky Note v1, HTTP Request v4.2 |
| Optional AI workflow in n8n | ✅ ran 3 modes | Model node disabled → `MODEL_DISABLED`. Pointed at a local stand-in server → verifier accepted 1 fact and rejected 2. Pointed at a dead port → `MODEL_CALL_FAILED`. All three fell back cleanly. |
| AI verifier rules | ✅ ran, 10 tests | Hand-written **mock** outputs. These test the verifier, **not any model**. |
| Real open-source model on held-out notes | ❌ not yet run | See "Run the tests yourself". |
| n8n 2.x import | ❌ not run | Tested only on 1.123.103 |

### Run the tests yourself

1. **Import and run on n8n.** Follow the steps above and confirm `assertions.allPassed: true` on `main`. Then switch the scenario to `partial_appeals_export` and `invalid_fixture` and check those too.
2. **Code-level suite:** `cd dev && node build.js && node test.js`. Requires Node 18 or later and nothing else.
3. **The held-out AI comparison** with a real model (below).

---

## Scale and cost: open source end to end

**Measured, not estimated** (`dev/volume.js` runs the workflow's own Code-node strings on synthetic histories):

| Decisions | Time, all stages | Packet size |
|---|---|---|
| ~1,000 | 0.1 s | 2.4 MB |
| ~10,000 | 0.7 s | 23 MB |
| ~100,000 | 8 s | 234 MB |

The logic scales roughly linearly, because every lookup is indexed. **The limit is payload, not compute.** n8n passes all the data between nodes, and a packet of a few hundred MB is too heavy for n8n.

So the production pattern is:
1. Keep the partner's exports as Parquet or CSV files, read-only.
2. Run `dev/scale/scope_query.sql` in **DuckDB** to do the scope search. It applies the same rules as the Find node, including excluding conflicting rows and flagging them as uncertain. Measured: **1,000,000 decisions scoped in about 1 s** on one CPU. Checked: it agrees with the workflow node **decision by decision** on `main`, `conflicting_rows` and `zero_matches` (`dev/scale/check_sql.py`).
3. Feed only the scoped candidates, usually hundreds rather than millions, into the n8n workflow for evidence reconstruction, classification and the packet. Paginate the Markdown report beyond a few hundred cases.

**Software cost: £0.**

| Component | Licence | Cost |
|---|---|---|
| n8n Community Edition, self-hosted | Fair-code [Sustainable Use License](https://github.com/n8n-io/n8n/blob/master/LICENSE.md) | Free for internal use. It is *not* OSI open source, which matters if you'd ever resell it as a hosted product. |
| DuckDB | MIT | Free |
| Ollama plus an open-weight model (optional) | MIT runtime. Model licences vary: check before use. | Free. Runs on your own machine, and no data leaves it. |

The baseline workflow needs no model, GPU or API key at all.

---

## Optional AI experiment (separate, off by default)

`appeal-to-impact-review.ai-extraction.workflow.json` uses a **local open-source model via Ollama**, not a paid API, so no data leaves the machine.

- **Input:** a small set of synthetic review notes that the rules-only workflow has **already scoped**.
- **Output schema:** enforced with Ollama's structured outputs (`format` = JSON schema). Each fact carries `recordId`, `factType`, an exact `span` and `uncertainty`.
- **Code checks everything:** the record ID must be in scope, the span must appear character for character in that record, and the fact type must be on the allowlist. A "ground before the decision" taken from a note written after the decision is rejected. Instruction-like spans are rejected. Fields such as `decisionId`, `classification` or `action` are stripped, and `decisionId` and timing come from the record, never from the model.
- **The model cannot** add candidates, change a classification or trigger anything. If it is disabled, fails, times out or returns junk, the rules-only result stands.

**To try it:** install [Ollama](https://ollama.com), run `ollama pull qwen2.5:7b-instruct` (or any instruction model that supports structured outputs), enable the **Call Local Model (Ollama)** node, and run the workflow.

**Held-out comparison** (`dev/ai_eval.js`):
1. Freeze the prompt using only the `dev` notes. Don't read the `heldout` notes or their labels while you do this.
2. Run `OLLAMA_URL=http://localhost:11434 MODEL=qwen2.5:7b-instruct node ai_eval.js`. It scores accepted facts against hand-written labels: **found**, **missed** and **falsely attributed**. RN-502 is the trap: a safety issue still "under review, not actioned" before the decision, which a careless model labels as an independent ground.
3. **Reviewer time:** give two reviewers the same 20 scoped cases. One works from the rules-only packet, the other from the packet plus verified AI facts. Time how long each takes to confirm every material fact, then swap the case sets.
4. **Decision rule:** keep AI out if it falsely attributes any fact, misses labelled facts without a clear time saving, or doesn't cut verification time by at least 25%. The working expectation is that it won't earn its place on structured shipment data, and might on long free-text notes.

The eval script's plumbing has been tested against a stand-in server only. **No real model result has been recorded yet.**

---

## Design assumptions

- The incident window applies to `decidedAt`, the time the rule ran.
- "Sufficient independent ground" is modelled explicitly (`sufficientAlone: true`). It counts only if `knownAt ≤ decidedAt` **and** its evidence document existed by then. A ground whose evidence is missing makes the case `INSUFFICIENT_EVIDENCE` and is never accepted on trust.
- To seed a review, an appeal must be overturned **and** either use a systemic reason code or cite a confirmed incident's evidence. One matching confirmed incident is required: none, more than one, or an unconfirmed match all stop the run.
- A decision with a batch, carrier or feed scope that is present and clearly different is excluded. One where the field is missing is uncertain.
- `RESTORED` in the current state table means the decision is not re-queued.
- An appeals export marked partial means appeal status is unknown for everyone without a matching row.

## Known limitations

- The incident window and batch list come from the incident record. If that record is wrong, the scope is wrong too, which is why near-boundary exclusions such as F1 are flagged.
- Carrier timestamps are taken from the platform's own feed export. A real pilot should check a sample against the carrier's records.
- The pilot models one rule, one failure type and one shipment signal per decision. Other failure modes would need their own defect test.
- The free-text excerpts in the report are flattened and truncated. They are shown for context and never interpreted.
- The Markdown report isn't paginated. Above a few hundred candidates, use the JSON.

---

## Running this with a real partner: read-only shadow pilot

**The minimum exports needed** (read-only extracts, with a manifest for each that records the covered interval, the extraction time and complete or partial status):

1. **Enforcement decisions with rule ID and version**, `decidedAt`, order and seller IDs, scope, and **which signal values the rule actually read**
2. **The current enforcement state** for each decision, kept separate from the original decision
3. **Shipment or tracking events** with carrier, feed scope, batch ID, scan time **and the time the platform ingested them**
4. **The incident record:** affected rule and version, carrier, batches, confirmed window, and its evidence
5. **Appeals** with outcome, reason code and evidence references
6. **Documented grounds**, with the time each became known (policy reviews, case outcomes)
7. Optionally, reports and review notes, which are enrichment only

**What blocks the pilot:**
- No rule or version history: you can't tell which decisions ran the faulty logic.
- No ingestion or visibility timestamp: you can't show what the platform could see at decision time, which is the whole test.
- Decisions that don't record the signal they consumed: you can only infer exposure, so most cases become `INSUFFICIENT_EVIDENCE`.
- No stable order or batch IDs, so joins fall back to seller ID, which is unsafe.
- Appeals or decision exports with unknown coverage: every count becomes "within the supplied exports" with large caveats.
- Legal or privacy limits on moving decision data. Run it inside the partner's environment and keep the n8n instance and DuckDB on their side.

**How to compare it with the team's normal incident review:** back-test on one past incident where the team has already adjudicated the affected set, and measure:

| Measure | Definition | What "better" looks like |
|---|---|---|
| Time to identify affected cases | From incident confirmed to affected list ready | Hours, not days |
| Missed affected cases | Adjudicated-affected decisions that the pilot did not flag (recall) | Fewer misses, especially sellers who never appealed |
| Unsupported flags | Flags reviewers reject (1 − precision) | At or below the manual process |
| Reviewer effort | Minutes per case to confirm the evidence | Lower, because evidence references arrive pre-assembled |
| Gaps surfaced | Cases routed to "needs data" that manual review resolved by assumption | Made visible rather than hidden |

Run it in shadow: produce the packet alongside the normal process, with no influence on decisions until those numbers are in.

---

## Sources

- n8n CLI commands (import, execute): https://docs.n8n.io/hosting/cli-commands/
- n8n Code node: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.code/
- n8n built-in methods and variables: https://docs.n8n.io/code/builtin
- n8n 2.0 breaking changes (publish/unpublish): https://docs.n8n.io/changelog/v20-breaking-changes
- n8n licence: https://github.com/n8n-io/n8n/blob/master/LICENSE.md
- Ollama structured outputs: https://docs.ollama.com/capabilities/structured-outputs
- DuckDB documentation: https://duckdb.org/docs/

Node types and typeVersions were also checked directly against the definitions in the installed n8n 1.123.103 package (`n8n-nodes-base`).

---

## Licence

MIT. See `LICENSE`. n8n itself is distributed under its own [Sustainable Use License](https://github.com/n8n-io/n8n/blob/master/LICENSE.md); this repository contains only workflow files and scripts, not n8n.

© 2026 Gaurav Shukla, Kybernic
