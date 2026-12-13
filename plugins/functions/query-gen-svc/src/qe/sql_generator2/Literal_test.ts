import { assertEquals } from "@std/assert";
import { Literal } from "./Literal.ts";

// A compared operand that exposes its attribute config, as Property does.
const attribute = (type: string) => ({
    getConfigProperty: (key: string) => (key === "type" ? type : null),
});

const literalComparedWith = (operand: unknown, value: unknown) => {
    const parent: any = { op: ">=", node: { operand: [operand] } };
    const literal = new Literal({ value }, "path", "operand", parent);
    parent.node.operand.push(literal);
    return literal;
};

const placeholderTypes = (literal: Literal) =>
    literal.getSQL().parameterPlaceholders.map((p) => p.type);

Deno.test("a date against a datetime attribute is a datetime parameter", () => {
    assertEquals(
        placeholderTypes(literalComparedWith(attribute("datetime"), "2025-05-20")),
        ["datetime"]
    );
    assertEquals(
        placeholderTypes(
            literalComparedWith(attribute("datetime"), "2025-05-20T09:36:04.000Z")
        ),
        ["datetime"]
    );
});

Deno.test("a timestamp against a time attribute stays a time parameter", () => {
    assertEquals(
        placeholderTypes(
            literalComparedWith(attribute("time"), "2025-05-20T09:36:04.000Z")
        ),
        ["time"]
    );
});

Deno.test("a date with no attribute to compare with stays a time parameter", () => {
    assertEquals(placeholderTypes(literalComparedWith({}, "2025-05-20")), [
        "time",
    ]);
});

Deno.test("a non-date string against a datetime attribute stays text", () => {
    assertEquals(
        placeholderTypes(literalComparedWith(attribute("datetime"), "yesterday")),
        ["text"]
    );
});
