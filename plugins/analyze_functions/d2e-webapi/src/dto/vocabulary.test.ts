import { deepStrictEqual } from "node:assert/strict";
import {
  IVocabulariesResponseDto,
  VocabulariesResponseDto,
} from "./vocabulary.ts";

Deno.test("VocabulariesResponseDto accepts null reference and version", () => {
  const rows: IVocabulariesResponseDto = [{
    VOCABULARY_ID: "None",
    VOCABULARY_NAME: "OMOP Standardized Vocabularies",
    VOCABULARY_REFERENCE: null,
    VOCABULARY_VERSION: null,
    VOCABULARY_CONCEPT_ID: 44819096,
  }];
  deepStrictEqual(VocabulariesResponseDto.safeParse(rows).success, true);
});
