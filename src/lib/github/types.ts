import type { z } from "zod";

import type {
  activeRepoSchema,
  contributionDaySchema,
  contributionLevelSchema,
  gitHubActivitySchema,
  repoSchema,
} from "./schema";

// Client components import this file, so the schemas stay in ./schema: zod is
// 63 KB gzipped with its language files.

/**
 * The GitHub account the Projects placard reads. The Macintosh on the
 * Projects shelf and the contact row link to the same profile.
 */
export const GITHUB_LOGIN = "chappyasel";
export const GITHUB_PROFILE_URL = `https://github.com/${GITHUB_LOGIN}`;
export const GITHUB_REPOSITORIES_URL = `${GITHUB_PROFILE_URL}?tab=repositories`;

export type GitHubContributionLevel = z.infer<typeof contributionLevelSchema>;
export type GitHubContributionDay = z.infer<typeof contributionDaySchema>;
export type GitHubRepo = z.infer<typeof repoSchema>;
export type GitHubActiveRepo = z.infer<typeof activeRepoSchema>;
export type GitHubYear = GitHubActivity["years"][number];
export type GitHubActivity = z.infer<typeof gitHubActivitySchema>;
