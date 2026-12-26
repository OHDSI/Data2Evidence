import { describe, expect, test } from "vitest";
import { EmptyCsvFileError, readCsvFile } from "./sourceFile";

const file = (text: string) => new File([text], "codes.csv", { type: "text/csv" });

describe("readCsvFile", () => {
  test("reads the header as columns and the rest as rows", async () => {
    const result = await readCsvFile(file("code,name\nA1,Aspirin\n"));
    expect(result.meta.fields).toEqual(["code", "name"]);
    expect(result.data).toEqual([{ code: "A1", name: "Aspirin" }]);
  });

  test.each([
    ["0 bytes", ""],
    ["a single newline", "\n"],
    ["blank lines and spaces", "  \r\n\n \t\n"],
  ])("rejects a file with %s as empty", async (_label, text) => {
    await expect(readCsvFile(file(text))).rejects.toBeInstanceOf(EmptyCsvFileError);
  });

  test("a header without rows is not empty", async () => {
    const result = await readCsvFile(file("code,name\n"));
    expect(result.meta.fields).toEqual(["code", "name"]);
    expect(result.data).toEqual([]);
  });
});
