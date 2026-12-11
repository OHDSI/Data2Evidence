/**
 * The one case list every "is this row a WebAPI data mart?" check is tested
 * against. The check is implemented in several services (portal, its WebAPI
 * resync loader, the idp migration SQL, usermgmt, jobplugins, analytics-svc),
 * and they must agree row for row.
 *
 * A data mart is an `omop` row whose source_dataset_id names a `webapi` row.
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
  // The dataset type the researcher role is built for.
  roleType: string;
}

const WEBAPI_PARENT: DatamartCaseRow = { id: "parent-webapi", type: "webapi", sourceDatasetId: null };
const SOURCE_PARENT: DatamartCaseRow = { id: "parent-source", type: "source", sourceDatasetId: null };

export const DATAMART_CASES: DatamartCase[] = [
  {
    name: "data mart under a webapi parent",
    dataset: { id: "datamart", type: "omop", sourceDatasetId: WEBAPI_PARENT.id },
    parent: WEBAPI_PARENT,
    isDatamart: true,
    ownsWebApiSource: true,
    roleType: "webapi",
  },
  {
    name: "legacy child of a source parent",
    dataset: { id: "legacy-child", type: "omop", sourceDatasetId: SOURCE_PARENT.id },
    parent: SOURCE_PARENT,
    isDatamart: false,
    ownsWebApiSource: false,
    roleType: "omop",
  },
  {
    name: "webapi row",
    dataset: WEBAPI_PARENT,
    parent: null,
    isDatamart: false,
    ownsWebApiSource: true,
    roleType: "webapi",
  },
  {
    name: "orphan whose parent row is gone",
    dataset: { id: "orphan", type: "omop", sourceDatasetId: "deleted-parent" },
    parent: null,
    isDatamart: false,
    ownsWebApiSource: false,
    roleType: "omop",
  },
];
