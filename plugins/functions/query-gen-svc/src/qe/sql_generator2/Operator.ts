import { AstElement } from "./AstElement";
import { QueryObject as qo } from "@alp/alp-base-utils";
import QueryObject = qo.QueryObject;
import { Literal } from "./Literal";
import { Property } from "./Property";
import { sqlFormat } from "@alp/alp-base-utils";
import { env } from "../../env";

export class Operator extends AstElement {
    constructor(
        public node,
        public path,
        public name,
        public parent,
        private op
    ) {
        super(node, path, name, parent);
    }

    /**
     * Renders an OR of `<expr> = <number>` comparisons that all share the same
     * left-hand expression as `(<expr> IN (n1, n2, ...))`.
     *
     * A concept set expands to one such comparison per concept, often thousands
     * once descendants are included. DuckDB evaluates an OR chain term by term on
     * every row but turns an IN list into a single lookup: on SynPUF 5% the same
     * cohort query went from 9.4 s to 0.11 s with identical results. HANA accepts
     * IN lists too. Each value stays a bound parameter, as before.
     *
     * Returns null for any other shape (text values, ranges, mixed columns, a
     * single comparison, join conditions), which keeps the usual OR rendering.
     * Text values are left alone because their rendering depends on
     * USE_LIKE_SEARCH and on case-insensitive ID matching.
     */
    private getInListSQL(): QueryObject | null {
        if (this.op.trim() !== "OR" || this.name === "joinOn") {
            return null;
        }
        const comparisons = this.node.operand;
        if (!Array.isArray(comparisons) || comparisons.length < 2) {
            return null;
        }
        let column: QueryObject = null;
        const values: QueryObject[] = [];
        for (const comparison of comparisons) {
            if (
                !(comparison instanceof Operator) ||
                comparison.op.trim() !== "=" ||
                comparison.name === "joinOn"
            ) {
                return null;
            }
            const sides = comparison.node.operand;
            if (!Array.isArray(sides) || sides.length !== 2) {
                return null;
            }
            const literals = sides.filter((x) => x instanceof Literal);
            if (
                literals.length !== 1 ||
                typeof literals[0].node.value !== "number"
            ) {
                return null;
            }
            const expression: QueryObject = sides
                .find((x) => !(x instanceof Literal))
                .getSQL();
            // The left-hand side must be the same plain expression in every
            // comparison; one that carries its own parameters is never merged.
            if (expression.parameterPlaceholders.length > 0) {
                return null;
            }
            if (column === null) {
                column = expression;
            } else if (expression.queryString !== column.queryString) {
                return null;
            }
            values.push(literals[0].getSQL());
        }
        return QueryObject.format(
            "(%Q IN (%Q))",
            column,
            QueryObject.format(", ").join(values)
        );
    }

    public getSQL(format: number) {
        const inList = this.getInListSQL();
        if (inList) {
            return inList;
        }
        if (this.op.trim() === "IS NULL" || this.op.trim() === "IS NOT NULL") {
            return QueryObject.format(
                "(%Q %UNSAFE)",
                this.node.operand[0].getSQL(),
                this.op
            );
        } else if (this.op.trim() === "UNION") {
            switch (format) {
                case sqlFormat.NESTED:
                    return QueryObject.format(
                        " %Q ",
                        QueryObject.format(" " + this.op + " ").join(
                            this.node.operand.map((x) =>
                                QueryObject.format(
                                    "SELECT * FROM  (%Q)",
                                    x.getSQL(format)
                                )
                            )
                        )
                    );
                case sqlFormat.TEMP_RESULTSET:
                default:
                    return QueryObject.format(
                        " %Q ",
                        QueryObject.format(" " + this.op + " ").join(
                            this.node.operand.map((x) =>
                                QueryObject.format(
                                    " SELECT * FROM  %Q ",
                                    x.getSQL()
                                )
                            )
                        )
                    );
            }
        } else if (this.op.trim() === "FULL OUTER JOIN") {
            if (!this.node.operand || this.node.operand.length < 2) {
                throw new Error(
                    "Minimum 2 operands must exist in Special Xor Type"
                );
            }

            let aWithoutFirstElement = this.node.operand.slice(1); // cut off the first element from the array

            let sMainQuery = "SELECT * FROM %Q %Q ";
            let aParameters = [];
            aParameters.push(
                QueryObject.format(
                    " (SELECT * FROM  %Q) FULL OUTER JOIN ",
                    this.node.operand[0].getSQL()
                )
            );

            /*
                Full Outer join query structure will be different if
                there are just two definitions when compared to another case where
               more than two definitions are involved
            **/
            if (aWithoutFirstElement.length >= 2) {
                sMainQuery += "%Q ";
                aParameters.push(
                    QueryObject.format(" ON 1<>1 " + this.op + " ").join(
                        aWithoutFirstElement.map((x) =>
                            QueryObject.format(
                                " (SELECT * FROM  %Q) ",
                                x.getSQL()
                            )
                        )
                    )
                );
                aParameters.push(QueryObject.format(" ON 1<>1 "));
            } else {
                aParameters.push(
                    QueryObject.format(
                        " (SELECT * FROM %Q) ON 1<>1 ",
                        aWithoutFirstElement[0].getSQL()
                    )
                );
            }

            aParameters.unshift(sMainQuery); // insert it as the first element in the array
            return QueryObject.format.apply(null, aParameters);
        } else if (this.op.trim() === "CONTAINS") {
            if (!this.node.operand || this.node.operand.length !== 2) {
                throw new Error("Exactly 2 operands must exist in Contains");
            }
            let fuzzySettings = 0;

            // Get fuzziness Configuration
            let property = this.node.operand.find((x) => x instanceof Property);
            fuzzySettings = property.getConfigProperty("fuzziness");

            if (fuzzySettings) {
                return QueryObject.format(
                    "%UNSAFE(%Q, FUZZY(%UNSAFE))",
                    this.op,
                    QueryObject.format(",").join(
                        this.node.operand.map((x) => x.getSQL())
                    ),
                    fuzzySettings
                );
            } else {
                return QueryObject.format(
                    "%UNSAFE(%Q)",
                    this.op,
                    QueryObject.format(",").join(
                        this.node.operand.map((x) => x.getSQL())
                    )
                );
            }

            // contains(column1, 'catz', FUZZY(0.8))
        } else if (this.op.trim() === "DAYS_BETWEEN") {
            if (!this.node.operand || this.node.operand.length !== 2) {
                throw new Error(
                    "Exactly 2 operands must exist in Days Between"
                );
            }

            return QueryObject.format(
                "(%UNSAFE(%Q))",
                this.op,
                QueryObject.format(",").join(
                    this.node.operand.map((x) => x.getSQL())
                )
            );
        } else if (this.op.trim() === "!=" || this.name === "joinOn") {
            //To handle != check for identical filtercards. Both with & without AND / OR operators.
            if (this.op.trim() === "!=") {
                const parent =
                    this.name === "joinOn" ? this.parent : this.parent.parent;
                const baseTableAlias =
                    parent.joinElements[
                        Object.keys(parent.joinElements).find((e) => {
                            if (
                                parent.joinElements[e].alias.indexOf(
                                    parent.node.alias
                                ) > -1
                            )
                                return e;
                        })
                    ].alias;

                const baseTableJoinConditionColumn =
                    parent.entityConfig.placeholderMap[
                        `${parent.entityConfig.baseEntity}.INTERACTION_ID`
                    ];

                let qos: QueryObject[] = this.node.operand.map(
                    (identicalOperand) => {
                        return QueryObject.format(
                            ` ${baseTableAlias}.${baseTableJoinConditionColumn} != "patient.${identicalOperand.node.alias}".${baseTableJoinConditionColumn} `
                        );
                    }
                );

                return new QueryObject().join(qos);
            } else if (this.op.trim() === "AND" || this.op.trim() === "OR") {
                const sql = QueryObject.format(
                    "(%Q)",
                    QueryObject.format(" " + this.op + " ").join(
                        this.node.operand.map((x) => {
                            return QueryObject.format(x.sql.queryString);
                        })
                    )
                );
                return sql;
            } else {
                throw new Error("Invalid structure for JoinOn Type");
            }
        } else if (this.node.operand.length === 2) {
            let literal = this.node.operand.find((x) => x instanceof Literal);

            if (literal && typeof literal.node.value === "string") {
                let IDCompare = false;
                let listOfIDColumns = AstElement.getConfig().getIDColumns();
                this.node.operand.forEach((element) => {
                    if (
                        listOfIDColumns.filter(
                            (val) =>
                                element.getSQL().queryString.indexOf(val) > -1
                        ).length > 0
                    ) {
                        IDCompare = true;
                    }
                });
                if (env.USE_LIKE_SEARCH === "true") {
                    this.op = "LIKE"
                }
                return QueryObject.format(
                    "(%Q)",
                    QueryObject.format(" " + this.op + " ").join(
                        this.node.operand.map((x) =>
                            x instanceof Literal && IDCompare
                                ? x.getSQLNoCase()
                                : x.getSQL()
                        )
                    )
                );
            } else {
                return QueryObject.format(
                    "(%Q)",
                    QueryObject.format(" " + this.op + " ").join(
                        this.node.operand.map((x) => x.getSQL())
                    )
                );
            }
        } else if (this.node.operand.length === 1) {
            return QueryObject.format(
                "(%UNSAFE(%Q))",
                this.op,
                QueryObject.format(",").join(
                    this.node.operand.map((x) => x.getSQL())
                )
            );
        } else if (this.node.operand.length > 2) {
            return QueryObject.format(
                "(%Q)",
                QueryObject.format(" " + this.op + " ").join(
                    this.node.operand.map((x) => x.getSQL())
                )
            );
        } else {
            return QueryObject.format("");
        }
    }
}
