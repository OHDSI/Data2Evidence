import { CopyStudyColumnMetadata, CopyStudyTableMetadata, SnapshotCopyConfig } from "../../../../types";

interface FilterSelection {
  isDateFilterSelected: boolean;
  isCohortFilterSelected: boolean;
  isTableFilterSelected: boolean;
}

interface FilterValues {
  date: string;
  copyStudySchemaMetadata: CopyStudyTableMetadata[];
  cohortDefinitionId: string;
}

export function buildSnapshotCopyConfig(selection: FilterSelection, values: FilterValues): SnapshotCopyConfig {
  const config: SnapshotCopyConfig = {};
  if (selection.isDateFilterSelected) {
    config.timestamp = `${values.date} 23:59:59`;
  }
  if (selection.isTableFilterSelected) {
    config.tableConfig = values.copyStudySchemaMetadata
      .filter((tableMetadata: CopyStudyTableMetadata) => tableMetadata.isSelected)
      .map((tableMetadata: CopyStudyTableMetadata) => ({
        tableName: tableMetadata.tableName,
        columnsToBeCopied: tableMetadata.tableColumnsMetadata
          .filter((columnMetaData: CopyStudyColumnMetadata) => columnMetaData.isSelected)
          .map((columnMetaData: CopyStudyColumnMetadata) => columnMetaData.columnName),
      }));
  }
  // Only the cohort id is sent; the server resolves its patients.
  if (selection.isCohortFilterSelected) {
    config.cohortDefinitionId = values.cohortDefinitionId;
  }
  return config;
}
