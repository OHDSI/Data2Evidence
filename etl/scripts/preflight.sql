-- Run with psql -X -v ON_ERROR_STOP=1. No payloads or credentials in output.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT name, batch FROM jobplugins.knex_migrations ORDER BY id;
SELECT c.type, count(DISTINCT c.id) AS canvases, count(g.id) AS revisions,
       count(DISTINCT c.last_flow_run_id) AS last_runs
FROM jobplugins."Canvas" c LEFT JOIN jobplugins."Graph" g ON g.canvas_id = c.id
GROUP BY c.type;
SELECT c.id, c.type, c.last_flow_run_id, g.id AS graph_id, g.version,
       md5(g.flow::text) AS content_checksum
FROM jobplugins."Canvas" c LEFT JOIN jobplugins."Graph" g ON g.canvas_id = c.id
ORDER BY c.id, g.version, g.id;
SELECT table_name, column_name, data_type FROM information_schema.columns
WHERE table_schema = 'jobplugins' AND table_name LIKE 'concept_mapping_%'
ORDER BY table_name, column_name;
DO $$
DECLARE
  t text;
  mismatches bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['Canvas', 'Graph'] LOOP
    IF to_regclass(format('trex.%I', t)) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM trex.%I old
        LEFT JOIN jobplugins.%I current_row USING (id)
        WHERE current_row.id IS NULL OR to_jsonb(old) IS DISTINCT FROM to_jsonb(current_row)', t, t)
        INTO mismatches;
      RAISE NOTICE '% legacy rows missing or different in % (review before cutover)', mismatches, t;
    END IF;
  END LOOP;
  IF to_regclass('jobplugins.concept_mapping_suggestion') IS NOT NULL THEN
    SELECT count(*) INTO mismatches FROM jobplugins.concept_mapping_suggestion;
    RAISE NOTICE 'Suggestions: %', mismatches;
    SELECT count(*) INTO mismatches FROM jobplugins.concept_mapping_row_flag;
    RAISE NOTICE 'Mapping flags: %', mismatches;
  END IF;
END $$;
COMMIT;
