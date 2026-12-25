import { z } from "zod";
import { BookmarkSchema, MaterializedCohortSchema } from "../api/types.ts";

export const ExplorationListItemSchema = BookmarkSchema.extend({
  materializedCohort: MaterializedCohortSchema.nullable(),
});

export const ExplorationListResponseDto = z.object({
  canMaterialize: z.boolean(),
  explorations: z.array(ExplorationListItemSchema),
});
export type IExplorationListResponseDto = z.infer<
  typeof ExplorationListResponseDto
>;
