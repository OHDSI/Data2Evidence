import { buildSnapshotCopyConfig } from "./buildSnapshotCopyConfig";

const none = { isDateFilterSelected: false, isCohortFilterSelected: false, isTableFilterSelected: false };
const values = {
  date: "2020-01-31",
  cohortDefinitionId: "12",
  copyStudySchemaMetadata: [
    {
      tableName: "person",
      isSelected: true,
      tableColumnsMetadata: [
        { columnName: "person_id", isSelected: true },
        { columnName: "gender", isSelected: false },
      ],
    },
    { tableName: "death", isSelected: false, tableColumnsMetadata: [] },
  ] as any,
};

describe("buildSnapshotCopyConfig", () => {
  it("is empty when no filter is selected", () => {
    expect(buildSnapshotCopyConfig(none, values)).toEqual({});
  });

  it("sends only the cohort id for a cohort filter, with no patient ids", () => {
    const config = buildSnapshotCopyConfig({ ...none, isCohortFilterSelected: true }, values);
    expect(config).toEqual({ cohortDefinitionId: "12" });
    expect(config).not.toHaveProperty("patientsToBeCopied");
  });

  it("combines the date, table and cohort filters", () => {
    expect(buildSnapshotCopyConfig({ isDateFilterSelected: true, isCohortFilterSelected: true, isTableFilterSelected: true }, values)).toEqual({
      timestamp: "2020-01-31 23:59:59",
      tableConfig: [{ tableName: "person", columnsToBeCopied: ["person_id"] }],
      cohortDefinitionId: "12",
    });
  });
});
