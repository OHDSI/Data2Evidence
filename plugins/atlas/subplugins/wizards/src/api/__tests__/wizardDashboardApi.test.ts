import { beforeEach, describe, expect, it, vi } from "vitest";
import client from "../../axios/request";
import { listDashboardNames } from "../wizardDashboardApi";

vi.mock("../../axios/request", () => ({ default: { get: vi.fn() } }));

const mockedGet = vi.mocked(client.get);

describe("listDashboardNames", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads the names of the cohort dashboards in the data source", async () => {
    mockedGet.mockResolvedValue({
      data: [{ name: "calculate-incidence", code: "app" }, { name: "calculate-mortality" }],
    });

    await expect(listDashboardNames("ds1")).resolves.toEqual(new Set(["calculate-incidence", "calculate-mortality"]));
    expect(mockedGet).toHaveBeenCalledWith("/d2e/system-portal/dataset/dashboard-codes", {
      params: { datasetId: "ds1", type: "cohort" },
    });
  });

  it.each([["<html></html>"], [null], [{ error: "nope" }]])(
    "rejects a response that is not a list: %j",
    async (data) => {
      mockedGet.mockResolvedValue({ data });

      await expect(listDashboardNames("ds1")).rejects.toThrow("Unable to load the dashboards of this data source");
    }
  );

  it("passes on a failed request", async () => {
    mockedGet.mockRejectedValue(new Error("Request failed with status code 500"));

    await expect(listDashboardNames("ds1")).rejects.toThrow("Request failed with status code 500");
  });
});
