import { z } from 'zod'

export const BookmarkSchema = z.object({
  bmkId: z.string(),
  bookmarkname: z.string(),
  bookmark: z.string(),
  viewname: z.string().nullable(),
  modified: z.string(),
  version: z.number().nullable(),
  user_id: z.string(),
  shared: z.boolean(),
  cohortDefinitionId: z.number().optional(),
  paConfigId: z.string().optional(),
})

export const MaterializedCohortSchema = z.object({
  id: z.number(),
  patientCount: z.number(),
  cohortDefinitionName: z.string(),
  createdOn: z.union([z.number(), z.string()]),
  description: z.string(),
  syntax: z.string().optional(),
})

