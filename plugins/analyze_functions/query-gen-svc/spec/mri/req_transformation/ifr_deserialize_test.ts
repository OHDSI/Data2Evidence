import { IFRFilter } from "../../../src/req_transformation/req/IFR/IFRDeserialize";
import { bookmarkToIFRBackend } from "../../../src/utils/formatter/BookmarkFormatter";

const configData = { configId: "cfg", configVersion: "A" };
const cards = { content: [], type: "BooleanContainer", op: "OR" };

describe("IFRFilter.deserialize", () => {
    it("treats a request without axes as having none", () => {
        const filter = new IFRFilter().deserialize({ configData, cards });
        expect(filter.axes).toEqual([]);
    });

    it("still requires configData", () => {
        expect(() => new IFRFilter().deserialize({ cards })).toThrow(
            /Missing configData/
        );
    });

    it("accepts a converted patient list bookmark", async () => {
        const ifr = await bookmarkToIFRBackend({
            filter: {
                configMetadata: { id: "cfg", version: "A" },
                cards: { content: [], type: "BooleanContainer", op: "OR" },
            },
        });
        const filter = new IFRFilter().deserialize(ifr);
        expect(filter.configMetadata.configId).toBe("cfg");
        expect(filter.axes).toEqual([]);
    });
});
