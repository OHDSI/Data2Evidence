"""The table filter must include the columns the cohort and date filters use.

Also keeps the TypeScript copy of those columns (checked by the API before a
flow starts) equal to CDM_COLUMN_FILTER_MAP.
"""

import json
import re
from pathlib import Path

import pytest

from create_cachedb_file_plugin.filter import CDM_COLUMN_FILTER_MAP, check_filter_columns_listed

TS_PATH = (
    Path(__file__).resolve().parents[4] / "functions" / "_shared" / "webapi-datamart-config.ts"
)


def _ts_columns() -> dict:
    source = TS_PATH.read_text()
    block = re.search(
        r"// BEGIN SNAPSHOT_FILTER_COLUMNS\n.*?= \{\n(.*?)\n\};\n// END SNAPSHOT_FILTER_COLUMNS",
        source,
        re.S,
    )
    assert block, "SNAPSHOT_FILTER_COLUMNS block not found in webapi-datamart-config.ts"
    return json.loads("{" + block.group(1).rstrip().rstrip(",") + "}")


def test_the_typescript_filter_columns_equal_the_cdm_column_filter_map():
    expected = {
        table: {
            "patient": entry.get("person_id_column"),
            "dates": [entry[k] for k in ("timestamp_column", "timestamp_end_column") if k in entry],
        }
        for table, entry in CDM_COLUMN_FILTER_MAP.items()
        if entry.keys() & {"person_id_column", "timestamp_column"}
    }
    assert _ts_columns() == expected


def test_a_table_filter_missing_the_date_column_is_refused_when_a_date_is_set():
    with pytest.raises(ValueError, match="condition_occurrence: condition_start_datetime"):
        check_filter_columns_listed({"condition_occurrence": ["condition_occurrence_id", "person_id"]}, False, True)


def test_a_period_table_missing_its_end_column_is_refused():
    with pytest.raises(ValueError, match="observation_period: observation_period_end_date"):
        check_filter_columns_listed(
            {"observation_period": ["person_id", "observation_period_start_date"]}, False, True
        )


def test_a_table_filter_missing_person_id_is_refused_when_a_cohort_is_set():
    with pytest.raises(ValueError, match="measurement: person_id"):
        check_filter_columns_listed({"measurement": ["measurement_id"]}, True, False)


def test_columns_are_matched_in_any_letter_case():
    check_filter_columns_listed({"condition_occurrence": ["PERSON_ID", "Condition_Start_Datetime"]}, True, True)


def test_nothing_is_required_without_a_cohort_or_a_date():
    check_filter_columns_listed({"condition_occurrence": ["condition_occurrence_id"]}, False, False)


def test_a_table_with_no_mapped_filter_column_is_not_checked():
    check_filter_columns_listed({"care_site": ["care_site_id"], "concept": ["concept_id"]}, True, True)


def test_a_missing_table_filter_is_not_checked():
    check_filter_columns_listed(None, True, True)


def test_a_table_listed_with_all_columns_is_not_checked():
    check_filter_columns_listed({"condition_occurrence": ["*"], "observation_period": ["*"]}, True, True)
