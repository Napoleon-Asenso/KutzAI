import { z } from "zod";

export const PROJECT_SEARCH_MIN_LENGTH = 2;
export const PROJECT_SEARCH_MAX_LENGTH = 100;

/**
 * FR-090 matches projects by title, source URL, and source author, so the
 * query is free text. The bounds keep a stray paste from turning into a
 * table-wide scan.
 */
export const projectSearchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(
      PROJECT_SEARCH_MIN_LENGTH,
      `Enter at least ${PROJECT_SEARCH_MIN_LENGTH} characters to search.`
    )
    .max(
      PROJECT_SEARCH_MAX_LENGTH,
      `Search terms are limited to ${PROJECT_SEARCH_MAX_LENGTH} characters.`
    ),
});

export type ProjectSearchQuery = z.infer<typeof projectSearchQuerySchema>;
