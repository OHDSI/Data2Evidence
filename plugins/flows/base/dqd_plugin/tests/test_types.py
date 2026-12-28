from dqd_plugin.types import DqdOptionsType, DqdParams

BASE = dict(
    datasetId="ds1",
    schemaName="cdm",
    databaseCode="db1",
    cdmVersionNumber="5.4",
    vocabSchemaName="vocab",
    resultsSchemaName="cdm_results",
    releaseDate="2026-01-01",
)


def test_use_trex_connection_defaults_to_true():
    opts = DqdOptionsType(**BASE)
    assert opts.useSourceConnection is False
    assert opts.use_trex_connection is True


def test_use_source_connection_disables_trex_connection():
    opts = DqdOptionsType(**BASE, useSourceConnection=True)
    assert opts.use_trex_connection is False


def test_use_source_connection_survives_model_dump_roundtrip():
    opts = DqdOptionsType(**BASE, useSourceConnection=True)
    again = DqdOptionsType(**opts.model_dump())
    assert again.use_trex_connection is False


def test_flow_params_inherit_the_source_connection_choice():
    # flow.py builds DqdParams from the options dump; the params object must
    # report the same connection choice, since set_trex_env_var reads it.
    opts = DqdOptionsType(**BASE, useSourceConnection=True)
    params = DqdParams(
        **opts.model_dump(),
        setDBDriverEnv="",
        connectionDetails="",
        use_trex_connection=opts.use_trex_connection,
    )
    assert params.use_trex_connection is False


def _params(**options):
    return DqdParams(**BASE, setDBDriverEnv="", connectionDetails="", **options)


def test_full_dataset_checks_use_the_qualified_cached_cdm():
    params = _params(cacheId="cache_1")
    schema = params.resolve_cohort_schema("cache_1.cdm", is_hana=False)
    assert schema == "cache_1.cdm"
    log = params.to_json_dict(cohort_schema=schema)
    assert log["cohortDatabaseSchema"] == "cache_1.cdm"
    assert log["resultsSchema"] == "cdm_results"


def test_cohort_filter_keeps_the_results_schema():
    params = _params(cohortDefinitionId="42")
    assert params.resolve_cohort_schema("cache_1.cdm", is_hana=False) == "cdm_results"


def test_explicit_and_materialized_cohort_schemas_take_precedence():
    params = _params(cohortDatabaseSchema="custom")
    assert params.resolve_cohort_schema("cache_1.cdm", is_hana=False) == "custom"
    params.materializedCohortDatabaseSchema = "materialized"
    assert params.resolve_cohort_schema("cdm", is_hana=True) == "materialized"


def test_hana_and_direct_connections_keep_the_results_schema():
    assert _params().resolve_cohort_schema("cdm", is_hana=True) == "cdm_results"
    source = _params(useSourceConnection=True)
    assert source.resolve_cohort_schema("db1.cdm", is_hana=False) == "cdm_results"
