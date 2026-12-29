import { assert, assertFalse } from "jsr:@std/assert@1";
import { CDWValidator } from "./CDWValidation";

const isCondition = (expression: string): boolean => {
  const validator = new CDWValidator(
    null as any,
    { advancedSettings: { tableMapping: { "@REF": "x.concept" } } } as any,
  );
  return validator.isValidCondition(
    validator.checkExpression(expression.toUpperCase()),
  );
};

const NAME = "lower(@REF.CONCEPT_NAME) LIKE lower('%@SEARCH_QUERY%') ESCAPE '!'";
const CODE =
  "lower(CAST(@REF.CONCEPT_CODE AS VARCHAR)) LIKE lower('%@SEARCH_QUERY%') ESCAPE '!'";

Deno.test("reference filters can search with LIKE and ESCAPE", () => {
  assert(isCondition(NAME));
  assert(isCondition(`@REF.DOMAIN_ID = 'Condition' AND ${NAME}`));
  assert(isCondition(`@REF.DOMAIN_ID = 'Condition' AND (${NAME} OR ${CODE})`));
  assert(isCondition("@REF.CONCEPT_NAME LIKE 'a%'"));
});

Deno.test("ESCAPE takes exactly one character", () => {
  assertFalse(isCondition("@REF.CONCEPT_NAME LIKE 'a%' ESCAPE '!!'"));
  assertFalse(isCondition("@REF.CONCEPT_NAME LIKE 'a%' ESCAPE"));
});
