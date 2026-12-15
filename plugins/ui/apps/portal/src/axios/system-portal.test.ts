import { SystemPortal } from "./system-portal";
import { LogResponseType } from "../constant";
import { request, requestNoCache } from "./request";

jest.mock("./request", () => ({
  request: jest.fn(),
  requestNoCache: jest.fn(),
}));

const mockRequest = request as jest.MockedFunction<typeof request>;
const mockRequestNoCache = requestNoCache as jest.MockedFunction<typeof requestNoCache>;

describe("SystemPortal.logAuditResponse", () => {
  it("posts the disclaimer response to the D2E-owned audit route", () => {
    const systemPortal = new SystemPortal();

    systemPortal.logAuditResponse(LogResponseType.DECLINED);

    expect(mockRequest).toHaveBeenCalledWith({
      baseURL: "system-portal/",
      url: "audit/log",
      method: "POST",
      data: { response: LogResponseType.DECLINED },
    });
  });
});

// Copilot review: `request` caches for a moment by its options as JSON, and
// FormData turns into {}, so a second file could get the first file's check
// result, or a second upload could be skipped. These must not be cached.
describe("SystemPortal resource uploads", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["checkResource", "dataset/resource/check"],
    ["addResource", "dataset/resource"],
  ] as const)("%s sends every file, without the request cache", (method, url) => {
    const systemPortal = new SystemPortal();
    const file = new File(["x"], "notes.txt");

    systemPortal[method]("ds-1", file);

    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockRequestNoCache).toHaveBeenCalledTimes(1);
    const options = mockRequestNoCache.mock.calls[0][0];
    expect(options.url).toBe(url);
    expect((options.data as FormData).get("file")).toBeInstanceOf(File);
  });
});
