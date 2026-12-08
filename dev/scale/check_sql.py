"""Cross-check: the DuckDB scope query must agree with the n8n 'Find Candidate Decisions' node, decision by decision.
Then time it on 1,000,000 synthetic decisions."""
import json, subprocess, sys, tempfile, os, time, duckdb
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
sql = open(os.path.join(here, 'scope_query.sql')).read().replace(':incident_id', "'INC-7001'")
fx = json.load(open(os.path.join(root, 'fixtures.json')))

def scenario_data(name):
    d = json.loads(json.dumps(fx['base'])); sc = fx['scenarios'][name]
    keys = {'appeals': 'appealId', 'enforcementDecisions': 'decisionId', 'enforcementStates': 'decisionId', 'shipmentEvidence': 'evidenceId', 'reports': 'recordId', 'reviewNotes': 'recordId'}
    for t, ids in sc.get('remove', {}).items(): d[t] = [r for r in d[t] if r[keys[t]] not in ids]
    for t, rows in sc.get('add', {}).items(): d[t] = d.get(t, []) + rows
    return d

def run_sql(d, con=None):
    con = con or duckdb.connect()
    tmp = tempfile.mkdtemp()
    for t, view in [('enforcementDecisions', 'enforcement_decisions'), ('shipmentEvidence', 'shipment_evidence'), ('incidents', 'incidents')]:
        p = os.path.join(tmp, t + '.json'); json.dump(d[t], open(p, 'w'))
        con.execute(f"CREATE OR REPLACE VIEW {view} AS SELECT * FROM read_json_auto('{p}', sample_size=-1)")
    return {r[0]: (r[3], r[4]) for r in con.execute(sql).fetchall()}

def run_js(name):
    js = r"""
const fs=require('fs');const wf=JSON.parse(fs.readFileSync(process.argv[1]));const by=Object.fromEntries(wf.nodes.map(n=>[n.name,n]));
let it={scenario:process.argv[2],appealId:''};for(const n of ['Load Demo Inputs','Validate Inputs','Qualify Seed Appeal','Find Candidate Decisions']){it=new Function('$input',by[n].parameters.jsCode)({first:()=>({json:it})})[0].json;}
const o={};it.candidates.forEach(c=>o[c.decisionId]=[c.bucket,c.scopeGaps[0]||'MATCHED']);it.excluded.forEach(x=>o[x.decisionId]=['EXCLUDED',x.reason]);console.log(JSON.stringify(o));"""
    out = subprocess.run(['node', '-e', js, os.path.join(root, 'out', 'appeal-to-impact-review.workflow.json'), name], capture_output=True, text=True, check=True).stdout
    return {k: tuple(v) for k, v in json.loads(out).items()}

ok = True
for name in ['main', 'conflicting_rows', 'zero_matches']:
    s, j = run_sql(scenario_data(name)), run_js(name)
    diffs = {k: (s.get(k), j.get(k)) for k in sorted(set(s) | set(j)) if s.get(k) != j.get(k)}
    print(f"{name}: {len(s)} decisions, SQL vs workflow node agree: {not diffs}" + (f" DIFFS {diffs}" if diffs else ''))
    ok &= not diffs

# Volume: 1,000,000 synthetic decisions generated inside DuckDB (no files), same query.
con = duckdb.connect()
con.execute("""CREATE TABLE enforcement_decisions AS SELECT 'DEC-V'||i AS decisionId, 'SEL-V'||(i%300000) AS sellerId, 'ORD-V'||i AS orderId,
  strftime(TIMESTAMP '2026-09-07 06:00:00' + INTERVAL (i%60) HOUR, '%Y-%m-%dT%H:%M:%SZ') AS decidedAt, 'LATE_SHIPMENT' AS ruleId,
  CASE WHEN i%17=0 THEN 'v2' ELSE 'v3' END AS ruleVersion, 'SELLER_ACCOUNT_SUSPENSION' AS scope,
  {'signal':'CARRIER_FIRST_SCAN','evidenceId':'EV-V'||i,'observedValue':'NO_SCAN_VISIBLE'} AS signalConsumed FROM range(1000000) t(i)""")
con.execute("""CREATE TABLE shipment_evidence AS SELECT 'EV-V'||i AS evidenceId, 'ORD-V'||i AS orderId, 'SEL-V'||(i%300000) AS sellerId, 'CARR-ALPHA' AS carrierId,
  'ALPHA-UK-TRACKING' AS feedScope, CASE WHEN i%5=0 THEN 'AL-20260906-C' WHEN i%2=1 THEN 'AL-20260907-A' ELSE 'AL-20260907-B' END AS feedBatchId FROM range(1000000) t(i)""")
con.execute("""CREATE TABLE incidents AS SELECT 'INC-7001' AS incidentId, 'LATE_SHIPMENT' AS affectedRuleId, 'v3' AS affectedRuleVersion, 'CARR-ALPHA' AS carrierId,
  'ALPHA-UK-TRACKING' AS feedScope, ['AL-20260907-A','AL-20260907-B'] AS affectedBatchIds, 'CONFIRMED' AS status, '2026-09-07T06:00:00Z' AS startAt, '2026-09-09T06:00:00Z' AS endAt""")
t = time.time(); rows = con.execute(f"SELECT bucket, count(*) FROM ({sql.rstrip().rstrip(';')}) GROUP BY bucket ORDER BY bucket").fetchall()
print(f"1,000,000 decisions scoped in {time.time()-t:.2f}s: {rows}")
sys.exit(0 if ok else 1)
