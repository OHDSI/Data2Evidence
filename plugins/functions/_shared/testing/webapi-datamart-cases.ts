/**
 * Shared dataset rows for tests of code that treats WebAPI data marts differently.
 * A data mart is a row of type `webapi_datamart`, whatever its parent is; the
 * cases include parents so a test can show the parent does not change the answer.
 */
export interface DatamartCaseRow {
  id: string;
  type: string;
  sourceDatasetId: string | null;
}

export interface DatamartCase {
  name: string;
  dataset: DatamartCaseRow;
  // The row named by dataset.sourceDatasetId, or null when there is none.
  parent: DatamartCaseRow | null;
  isDatamart: boolean;
  ownsWebApiSource: boolean;
}

const WEBAPI_PARENT: DatamartCaseRow = { id: "parent-webapi", type: "webapi", sourceDatasetId: null };
const SOURCE_PARENT: DatamartCaseRow = { id: "parent-source", type: "source", sourceDatasetId: null };

export const DATAMART_CASES: DatamartCase[] = [
  {
    name: "data mart under a webapi parent",
    dataset: { id: "datamart", type: "webapi_datamart", sourceDatasetId: WEBAPI_PARENT.id },
    parent: WEBAPI_PARENT,
    isDatamart: true,
    ownsWebApiSource: true,
  },
  {
    name: "legacy child of a source parent",
    dataset: { id: "legacy-child", type: "omop", sourceDatasetId: SOURCE_PARENT.id },
    parent: SOURCE_PARENT,
    isDatamart: false,
    ownsWebApiSource: false,
  },
  {
    name: "webapi row",
    dataset: WEBAPI_PARENT,
    parent: null,
    isDatamart: false,
    ownsWebApiSource: true,
  },
  {
    name: "data mart whose parent row is gone",
    dataset: { id: "orphan", type: "webapi_datamart", sourceDatasetId: "deleted-parent" },
    parent: null,
    isDatamart: true,
    ownsWebApiSource: true,
  },
  {
    name: "omop child of a webapi parent",
    dataset: { id: "omop-child", type: "omop", sourceDatasetId: WEBAPI_PARENT.id },
    parent: WEBAPI_PARENT,
    isDatamart: false,
    ownsWebApiSource: false,
  },
];
