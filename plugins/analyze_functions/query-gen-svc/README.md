# Synthetic cohort regression tests

Install Python DuckDB with `python -m pip install duckdb==1.4.4` and run
`python spec/qe/golden.py` from this directory with Deno 2 on PATH.
Add scenarios to `spec/qe/cohorts.json`. Each filter contains an attribute,
operator and value. Filters combine with AND. The optional concepts array
supplies the terminology lookup for the synthetic diagnosis set.

The suite generates two aggregate queries per scenario, grouped by subject
and gender respectively. It executes legacy and SQLRender-RS translations
in an in-memory DuckDB and checks exact subject IDs, grouped counts and
totals against the six synthetic records in `golden.py`. The threshold is
one for these fixtures only. This suite does not exercise HTTP endpoints,
real terminology services or the production Trex runtime.
