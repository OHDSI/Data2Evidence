import { QueryObject as qo } from "@alp/alp-base-utils";
import QueryObject = qo.QueryObject;
import { AstElement } from "./AstElement";
import { With } from "./With";
import { Property } from "./Property";
import { Query } from "./Query";
import { Def } from "./Def";
import { Retrieve } from "./Retrieve";
import { ExpressionRef } from "./ExpressionRef";
import { Source } from "./Source";
import { Statement } from "./Statement";
import { Literal } from "./Literal";
import { Aggregation } from "./Aggregation";
import { Operator } from "./Operator";

/**
 * Rewrites, in place, an Or whose operands are all `Equal(<property>, <number>)`
 * on the same property into `In(<property>, <number>, ...)`, and returns true.
 * Any other Or is left alone and false is returned.
 *
 * A concept set expands to one such comparison per concept, often thousands
 * once descendants are included. Kept as an Or, every comparison carries its
 * own Property node, and each of those resolves its attribute config, registers
 * its join and renders its column. As an In there is one Property, and the SQL
 * is a single `<column> IN (...)`, which DuckDB also evaluates far faster than
 * an OR chain. Each number stays a bound parameter.
 *
 * Text values are not collapsed, because their rendering depends on
 * USE_LIKE_SEARCH and on case-insensitive ID matching.
 */
export function collapseOrOfEqualsToIn(node): boolean {
    const comparisons = node?.operand;
    if (!Array.isArray(comparisons) || comparisons.length < 2) {
        return false;
    }
    let property = null;
    let propertyKey: string = null;
    const literals = [];
    for (const comparison of comparisons) {
        if (comparison?.type !== "Equal" || !Array.isArray(comparison.operand) || comparison.operand.length !== 2) {
            return false;
        }
        const prop = comparison.operand.find((x) => x?.type === "Property");
        const literal = comparison.operand.find((x) => x?.type === "Literal");
        if (!prop || !literal || typeof literal.value !== "number") {
            return false;
        }
        const key = JSON.stringify(prop);
        if (propertyKey === null) {
            property = prop;
            propertyKey = key;
        } else if (key !== propertyKey) {
            return false;
        }
        literals.push(literal);
    }
    node.type = "In";
    node.operand = [property, ...literals];
    return true;
}

export function getAstFactory(config): AstFactory {
    AstElement.__astFactory = new AstFactory(config);
    return AstElement.__astFactory;
}

export class AstFactory {
    private classmap = {
        statement: (x, y, z, w) => new Statement(x, y, z, w),
        def: (x, y, z, w) => new Def(x, y, z, w),
        Literal: (x, y, z, w) => new Literal(x, y, z, w),
        Property: (x, y, z, w) => new Property(x, y, z, w),
        With: (x, y, z, w) => new With(x, y, z, w),
        Without: (x, y, z, w) => new With(x, y, z, w),
        LeftJoin: (x, y, z, w) => new With(x, y, z, w),
        Retrieve: (x, y, z, w) => new Retrieve(x, y, z, w),
        source: (x, y, z, w) => new Source(x, y, z, w),
        Query: (x, y, z, w) => new Query(x, y, z, w),
        //suchThat: (x, y, z, w) => new SuchThat(x, y, z, w),
        ExpressionRef: (x, y, z, w) => new ExpressionRef(x, y, z, w),
        Greater: (x, y, z, w) => new Operator(x, y, z, w, " > "),
        GreaterOrEqual: (x, y, z, w) => new Operator(x, y, z, w, " >= "),
        Less: (x, y, z, w) => new Operator(x, y, z, w, " < "),
        LessOrEqual: (x, y, z, w) => new Operator(x, y, z, w, " <= "),
        Equal: (x, y, z, w) => new Operator(x, y, z, w, " = "),
        NotEqual: (x, y, z, w) => new Operator(x, y, z, w, " != "),
        DurationBetween: (x, y, z, w) =>
            new Operator(x, y, z, w, " DAYS_BETWEEN "),
        Or: (x, y, z, w) => new Operator(x, y, z, w, " OR "),
        In: (x, y, z, w) => new Operator(x, y, z, w, " IN "),
        IsNotNull: (x, y, z, w) => new Operator(x, y, z, w, " IS NOT NULL "),
        IsNull: (x, y, z, w) => new Operator(x, y, z, w, " IS NULL "),
        And: (x, y, z, w) => new Operator(x, y, z, w, " AND "),
        AggregateExpression: (x, y, z, w) => new Aggregation(x, y, z, w),
        start: (x, y, z, w) => new Operator(x, y, z, w, ""),
        end: (x, y, z, w) => new Operator(x, y, z, w, ""),
        Union: (x, y, z, w) => new Operator(x, y, z, w, " UNION "),
        SXor: (x, y, z, w) => new Operator(x, y, z, w, " FULL OUTER JOIN "),
        contains: (x, y, z, w) => new Operator(x, y, z, w, " CONTAINS "),
    };

    constructor(config) {
        AstElement.__config = config;
    }

    public astElementFactory(node, path, name, parent: AstElement): AstElement {
        if (!node) {
            return null;
        }
        let nodetype = this.getType(node, path, name);
        if (nodetype === "Or" && collapseOrOfEqualsToIn(node)) {
            nodetype = "In";
        }
        if (nodetype in this.classmap) {
            let instance = this.classmap[nodetype](node, path, name, parent);
            return instance;
        } else {
            return new AstElement(node, path, name, parent);
        }
    }

    private getType(node, path, name) {
        if ("type" in node) {
            return node.type;
        }
        return name;
    }
}
