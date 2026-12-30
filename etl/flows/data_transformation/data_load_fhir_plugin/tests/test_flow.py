import json
import logging
import sys
import types
from unittest.mock import MagicMock, call

import pytest

# flow.py imports DB/API clients at module level; none are exercised for real here,
# so stub them to keep these tests free of database and network dependencies.
for _name, _attr in (
    ("_shared_flow_utils.dao.DBDao", "DBDao"),
    ("_shared_flow_utils.api.FhirAPI", "FhirAPI"),
    ("_shared_flow_utils.api.PortalServerAPI", "PortalServerAPI"),
):
    _module = types.ModuleType(_name)
    setattr(_module, _attr, MagicMock())
    sys.modules.setdefault(_name, _module)

from data_load_fhir_plugin import flow as fhir_flow  # noqa: E402
from data_load_fhir_plugin.types import DataloadOptions, FileType  # noqa: E402

PATIENT = {"resourceType": "Patient", "id": "mtc-p1", "gender": "female", "birthDate": "1970-05-15"}
OBSERVATION = {
    "resourceType": "Observation",
    "status": "final",
    "code": {"coding": [{"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"}]},
    "subject": {"reference": "Patient/mtc-p1"},
    "effectiveDateTime": "2004-10-09",
    "valueQuantity": {"value": 72, "unit": "beats/minute", "system": "http://unitsofmeasure.org", "code": "/min"},
}


def write_json(tmp_path, name, content):
    path = tmp_path / name
    path.write_text(json.dumps(content))
    return FileType(path=str(path))


def write_ndjson(tmp_path, name, resources):
    path = tmp_path / name
    path.write_text("\n".join(json.dumps(r) for r in resources) + "\n")
    return FileType(path=str(path))


# ---------------------------------------------------------------------------
# get_unique_resource_types_from_file
# ---------------------------------------------------------------------------

def test_json_array_of_resources(tmp_path):
    f = write_json(tmp_path, "Observation.json", [PATIENT, OBSERVATION])
    assert fhir_flow.get_unique_resource_types_from_file(f) == ["Patient", "Observation"]


def test_single_resource(tmp_path):
    f = write_json(tmp_path, "Patient.json", PATIENT)
    assert fhir_flow.get_unique_resource_types_from_file(f) == ["Patient"]


def test_bundle_returns_entry_types(tmp_path):
    bundle = {"resourceType": "Bundle", "type": "collection",
              "entry": [{"resource": PATIENT}, {"resource": OBSERVATION}, {"resource": PATIENT}]}
    f = write_json(tmp_path, "bundle.json", bundle)
    assert fhir_flow.get_unique_resource_types_from_file(f) == ["Patient", "Observation"]


def test_ndjson(tmp_path):
    f = write_ndjson(tmp_path, "data.ndjson", [PATIENT, OBSERVATION, PATIENT])
    assert fhir_flow.get_unique_resource_types_from_file(f) == ["Patient", "Observation"]


@pytest.mark.parametrize("content, message", [
    ([PATIENT, {"id": "no-type"}], "No resourceType found for entry at index 1"),
    ([PATIENT, "not-an-object"], "Expected a FHIR resource object at index 1"),
])
def test_invalid_json_content_raises_value_error(tmp_path, content, message):
    f = write_json(tmp_path, "bad.json", content)
    with pytest.raises(ValueError, match=message):
        fhir_flow.get_unique_resource_types_from_file(f)


def test_malformed_ndjson_line_raises_value_error(tmp_path):
    path = tmp_path / "bad.ndjson"
    path.write_text(json.dumps(PATIENT) + "\n{not json\n")
    with pytest.raises(ValueError, match="line 2"):
        fhir_flow.get_unique_resource_types_from_file(FileType(path=str(path)))


def test_unsupported_extension_raises_value_error(tmp_path):
    path = tmp_path / "data.csv"
    path.write_text("a,b")
    with pytest.raises(ValueError, match="Unsupported file type"):
        fhir_flow.get_unique_resource_types_from_file(FileType(path=str(path)))


# ---------------------------------------------------------------------------
# load_data: the original crash (a top-level list reaching .get())
# ---------------------------------------------------------------------------

def test_load_data_posts_each_resource_of_a_json_array(tmp_path, monkeypatch):
    fhir_api = MagicMock()
    monkeypatch.setattr(fhir_flow, "FhirAPI", MagicMock(return_value=fhir_api))
    f = write_json(tmp_path, "Observation.json", [PATIENT, OBSERVATION])

    fhir_flow.load_data.fn("FHIR_TOKEN", f, logging.getLogger("test"))

    assert fhir_api.post.call_args_list == [
        call("FHIR_TOKEN", "Patient", PATIENT),
        call("FHIR_TOKEN", "Observation", OBSERVATION),
    ]


def test_load_data_posts_ndjson_bundle_to_dataset_root(tmp_path, monkeypatch):
    fhir_api = MagicMock()
    monkeypatch.setattr(fhir_flow, "FhirAPI", MagicMock(return_value=fhir_api))
    bundle = {"resourceType": "Bundle", "type": "collection", "entry": [{"resource": PATIENT}]}
    f = write_ndjson(tmp_path, "bundle.ndjson", [bundle])

    fhir_flow.load_data.fn("FHIR_TOKEN", f, logging.getLogger("test"))

    fhir_api.post.assert_called_once_with("FHIR_TOKEN", "", bundle)


# ---------------------------------------------------------------------------
# flow: validate before truncate
# ---------------------------------------------------------------------------

@pytest.fixture
def mocks(monkeypatch):
    m = types.SimpleNamespace(
        truncate=MagicMock(), load=MagicMock(), parent=MagicMock(),
    )
    m.parent.attach_mock(m.truncate, "truncate")
    m.parent.attach_mock(m.load, "load")
    monkeypatch.setattr(fhir_flow, "truncate_fhir_tables", m.truncate)
    monkeypatch.setattr(fhir_flow, "load_data", m.load)
    monkeypatch.setattr(fhir_flow, "get_fhir_dataset_schema", MagicMock(return_value="fhir_schema"))
    monkeypatch.setattr(fhir_flow, "get_run_logger", lambda: logging.getLogger("test"))
    monkeypatch.setattr(fhir_flow, "Variable", MagicMock())
    monkeypatch.setattr(fhir_flow, "DBDao", MagicMock())
    monkeypatch.setattr(fhir_flow, "PortalServerAPI", MagicMock())
    return m


def run_flow(files, truncate_tables=True):
    options = DataloadOptions(files=files, truncate_tables=truncate_tables, dataset_token="FHIR_TOKEN")
    fhir_flow.data_load_fhir_plugin.fn(options)


def test_json_array_is_truncated_then_loaded(tmp_path, mocks):
    f = write_json(tmp_path, "Observation.json", [PATIENT, OBSERVATION])

    run_flow([f])

    mocks.truncate.assert_called_once()
    assert mocks.truncate.call_args.args[0] == ["Patient", "Observation"]
    assert mocks.truncate.call_args.args[1] == "fhir_schema"
    mocks.load.assert_called_once()
    names = [c[0] for c in mocks.parent.mock_calls]
    assert names.index("truncate") < names.index("load")


def test_invalid_file_does_not_truncate_or_load_anything(tmp_path, mocks):
    good = write_json(tmp_path, "good.json", [PATIENT])
    bad = write_json(tmp_path, "bad.json", [PATIENT, {"id": "no-type"}])

    with pytest.raises(ValueError):
        run_flow([good, bad])

    mocks.truncate.assert_not_called()
    mocks.load.assert_not_called()


@pytest.mark.parametrize("bad_item", [
    {"resourceType": ["Observation"]},
    {"resourceType": 5},
    {"resourceType": "Bundle", "entry": [{"resource": {"resourceType": ["Observation"]}}]},
])
def test_non_string_resource_type_does_not_truncate_or_load(tmp_path, mocks, bad_item):
    f = write_json(tmp_path, "bad.json", [PATIENT, bad_item])

    with pytest.raises(ValueError, match="resourceType must be a string"):
        run_flow([f])

    mocks.truncate.assert_not_called()
    mocks.load.assert_not_called()


def test_missing_file_does_not_truncate(tmp_path, mocks):
    with pytest.raises(FileNotFoundError):
        run_flow([FileType(path=str(tmp_path / "missing.json"))])

    mocks.truncate.assert_not_called()
    mocks.load.assert_not_called()


def test_tables_shared_between_files_are_truncated_once(tmp_path, mocks):
    f1 = write_json(tmp_path, "a.json", [PATIENT])
    f2 = write_ndjson(tmp_path, "b.ndjson", [PATIENT, OBSERVATION])

    run_flow([f1, f2])

    assert mocks.truncate.call_args_list == [
        call(["Patient"], "fhir_schema", fhir_flow.DBDao.return_value, logging.getLogger("test")),
        call(["Observation"], "fhir_schema", fhir_flow.DBDao.return_value, logging.getLogger("test")),
    ]
    assert mocks.load.call_count == 2
    names = [c[0] for c in mocks.parent.mock_calls]
    assert names == ["truncate", "load", "truncate", "load"]


def test_later_file_tables_are_not_truncated_if_earlier_upload_fails(tmp_path, mocks):
    f1 = write_json(tmp_path, "a.json", [PATIENT])
    f2 = write_json(tmp_path, "b.json", [OBSERVATION])
    mocks.load.side_effect = RuntimeError("upload failed")

    with pytest.raises(RuntimeError, match="upload failed"):
        run_flow([f1, f2])

    mocks.truncate.assert_called_once()
    assert mocks.truncate.call_args.args[0] == ["Patient"]
    mocks.load.assert_called_once()


def test_no_truncate_when_flag_is_false(tmp_path, mocks):
    f = write_json(tmp_path, "Observation.json", [PATIENT, OBSERVATION])

    run_flow([f], truncate_tables=False)

    mocks.truncate.assert_not_called()
    mocks.load.assert_called_once()
