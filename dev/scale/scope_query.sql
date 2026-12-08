-- Appeal to Impact Review: scope search as SQL (DuckDB dialect; Postgres needs minor changes, e.g. = ANY() for list_contains).
-- Purpose: at production volume, run THIS over the read-only exports (Parquet/CSV) and pass only the scoped
-- candidates to the n8n workflow. Same rules as the "Find Candidate Decisions" node.
-- Input views expected: enforcement_decisions, shipment_evidence, incidents (columns as in fixtures.json).
-- Parameter: replace :incident_id (the incident confirmed by the Qualify step; never chosen by guesswork).

WITH inc AS (
  SELECT * FROM incidents WHERE incidentId = :incident_id AND status = 'CONFIRMED'
),
-- Identical duplicate rows collapse; rows that share an ID but differ are conflicts and are never resolved here.
ship_distinct AS (SELECT DISTINCT * FROM shipment_evidence),
ship_conflicts AS (SELECT evidenceId FROM ship_distinct GROUP BY evidenceId HAVING count(*) > 1),
ship AS (SELECT * FROM ship_distinct WHERE evidenceId NOT IN (SELECT evidenceId FROM ship_conflicts)),
ship_conflict_orders AS (SELECT DISTINCT orderId FROM ship_distinct WHERE evidenceId IN (SELECT evidenceId FROM ship_conflicts)),
dec AS (SELECT DISTINCT * FROM enforcement_decisions)
SELECT
  d.decisionId, d.sellerId, d.orderId,
  CASE
    WHEN d.ruleId <> inc.affectedRuleId THEN 'EXCLUDED'
    WHEN d.ruleVersion <> inc.affectedRuleVersion THEN 'EXCLUDED'
    WHEN d.decidedAt IS NULL THEN 'UNCERTAIN'
    WHEN CAST(d.decidedAt AS TIMESTAMP) < CAST(inc.startAt AS TIMESTAMP) OR CAST(d.decidedAt AS TIMESTAMP) >= CAST(inc.endAt AS TIMESTAMP) THEN 'EXCLUDED'
    WHEN d.orderId IN (SELECT orderId FROM ship_conflict_orders) THEN 'UNCERTAIN'
    WHEN s.evidenceId IS NULL THEN 'UNCERTAIN'
    WHEN s.sellerId <> d.sellerId THEN 'UNCERTAIN'
    WHEN s.carrierId IS NOT NULL AND s.carrierId <> inc.carrierId THEN 'EXCLUDED'
    WHEN inc.feedScope IS NOT NULL AND s.feedScope IS NOT NULL AND s.feedScope <> inc.feedScope THEN 'EXCLUDED'
    WHEN s.feedBatchId IS NOT NULL AND NOT list_contains(inc.affectedBatchIds, s.feedBatchId) THEN 'EXCLUDED'
    WHEN s.carrierId IS NULL OR (inc.feedScope IS NOT NULL AND s.feedScope IS NULL) OR s.feedBatchId IS NULL THEN 'UNCERTAIN'
    ELSE 'IN_SCOPE'
  END AS bucket,
  CASE
    WHEN d.ruleId <> inc.affectedRuleId THEN 'DIFFERENT_RULE'
    WHEN d.ruleVersion <> inc.affectedRuleVersion THEN 'RULE_VERSION_MISMATCH'
    WHEN d.decidedAt IS NULL THEN 'MISSING_DECIDED_AT'
    WHEN CAST(d.decidedAt AS TIMESTAMP) < CAST(inc.startAt AS TIMESTAMP) OR CAST(d.decidedAt AS TIMESTAMP) >= CAST(inc.endAt AS TIMESTAMP) THEN 'OUTSIDE_INCIDENT_WINDOW'
    WHEN d.orderId IN (SELECT orderId FROM ship_conflict_orders) THEN 'SOURCE_CONFLICT'
    WHEN s.evidenceId IS NULL THEN 'MISSING_SHIPMENT_RECORD'
    WHEN s.sellerId <> d.sellerId THEN 'SELLER_ORDER_MISMATCH'
    WHEN s.carrierId IS NOT NULL AND s.carrierId <> inc.carrierId THEN 'DIFFERENT_CARRIER'
    WHEN inc.feedScope IS NOT NULL AND s.feedScope IS NOT NULL AND s.feedScope <> inc.feedScope THEN 'DIFFERENT_FEED_SCOPE'
    WHEN s.feedBatchId IS NOT NULL AND NOT list_contains(inc.affectedBatchIds, s.feedBatchId) THEN 'BATCH_NOT_AFFECTED'
    WHEN s.carrierId IS NULL THEN 'MISSING_CARRIER'
    WHEN inc.feedScope IS NOT NULL AND s.feedScope IS NULL THEN 'MISSING_FEED_SCOPE'
    WHEN s.feedBatchId IS NULL THEN 'MISSING_BATCH_LINK'
    ELSE 'MATCHED'
  END AS reason
FROM dec d
CROSS JOIN inc
-- Join key: orderId (+ the evidence the decision actually consumed). sellerId is checked, never used alone.
LEFT JOIN ship s
  ON s.orderId = d.orderId
 AND (d.signalConsumed IS NULL OR d.signalConsumed.evidenceId IS NULL OR s.evidenceId = d.signalConsumed.evidenceId)
ORDER BY d.decisionId;
