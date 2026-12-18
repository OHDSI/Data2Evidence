import pytest

pydantic = pytest.importorskip("pydantic")

from create_cachedb_file_plugin.types import CreateCacheOptions


def _options(**overrides):
    payload = {
        "flowActionType": "create_datamart_cache",
        "databaseCode": "alpdev_pg",
        "schemaName": "cdmdefault",
        "tablesToCreateDuckdbFtsIndex": ["concept"],
    }
    payload.update(overrides)
    return CreateCacheOptions(**payload)


def test_fresh_copy_defaults_to_false():
    assert _options().fresh_copy is False
    assert _options().dry_run is False


def test_fresh_copy_accepts_the_camel_case_alias():
    assert _options(freshCopy=True).fresh_copy is True
    assert _options(dryRun=True).dry_run is True


def test_results_structure_only_defaults_to_false_and_accepts_the_camel_case_alias():
    assert _options().results_structure_only is False
    assert _options(resultsStructureOnly=True).results_structure_only is True


TABLE_ONLY_CONFIG = {"tableConfig": [{"tableName": "person", "columnsToBeCopied": ["person_id"]}]}


@pytest.mark.parametrize("config", [None, {}, TABLE_ONLY_CONFIG], ids=["no config", "empty config", "table-only config"])
def test_a_structure_only_results_schema_is_built_with_or_without_a_snapshot_config(config):
    extra = {"snapshotCopyConfig": config} if config is not None else {}
    options = _options(resultsSchemaName="cdmresults", resultsStructureOnly=True, **extra)
    assert options.runs_results_pass is True


def test_a_snapshot_config_still_skips_a_results_copy():
    assert _options(resultsSchemaName="cdmresults").runs_results_pass is True
    assert _options(resultsSchemaName="cdmresults", snapshotCopyConfig={}).runs_results_pass is False
    assert _options(resultsSchemaName="cdmresults", snapshotCopyConfig=TABLE_ONLY_CONFIG).runs_results_pass is False


def test_no_results_pass_without_a_distinct_results_schema():
    assert _options(resultsStructureOnly=True).runs_results_pass is False
    assert _options(resultsSchemaName="cdmdefault", resultsStructureOnly=True).runs_results_pass is False


FULL_FILTERS = {
    **TABLE_ONLY_CONFIG,
    "patientsToBeCopied": [1, 2],
    "timestamp": "2020-01-01 23:59:59",
}


@pytest.mark.parametrize(
    "config",
    [
        {"patientsToBeCopied": [1, 2]},
        {"timestamp": "2020-01-01 23:59:59"},
        {"patientsToBeCopied": [1, 2], "timestamp": "2020-01-01 23:59:59"},
        FULL_FILTERS,
    ],
    ids=["patient filter", "date filter", "patient and date filter", "table, patient and date filter"],
)
def test_a_structure_only_results_schema_is_built_whatever_filters_the_snapshot_config_sets(config):
    options = _options(resultsSchemaName="cdmresults", resultsStructureOnly=True, snapshotCopyConfig=config)
    assert options.runs_results_pass is True


def test_the_filters_reach_the_copy_parameters_under_their_camel_case_names():
    config = _options(snapshotCopyConfig=FULL_FILTERS).snapshot_copy_config
    assert config.patients_to_be_copied == [1, 2]
    assert config.timestamp == "2020-01-01 23:59:59"
    assert config.table_config_to_dict() == {"person": ["person_id"]}
