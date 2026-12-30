import { quoteLiteral } from "../../src/utils/quoteLiteral.ts";

describe("quoteLiteral", () => {
    it("wraps plain values unchanged", () => {
        expect(quoteLiteral("Diabetes")).toBe("'Diabetes'");
        expect(quoteLiteral(42)).toBe("'42'");
    });

    it("keeps names containing quotes inside the literal", () => {
        expect(quoteLiteral("O'Brien")).toBe("'O''Brien'");
        expect(quoteLiteral("x'||'y")).toBe("'x''||''y'");
    });
});
