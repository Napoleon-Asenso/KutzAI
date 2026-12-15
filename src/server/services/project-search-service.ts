import "server-only";
import { ProjectStatus, SourceType, WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";
import type { ProjectSearchQuery } from "@/lib/validation/project-search";

export const PROJECT_SEARCH_LIMIT = 6;

export interface ProjectSearchItemDto {
  id: string;
  title: string;
  sourceType: SourceType;
  status: ProjectStatus;
  sourceAuthor: string | null;
  sourcePlatform: string | null;
  createdAt: string;
}

/**
 * FR-090: search matches title, source URL, and source author. Every query is
 * scoped to the session workspace so a search can never reveal another
 * workspace's projects.
 */
export async function searchProjects(
  query: ProjectSearchQuery
): Promise<ProjectSearchItemDto[]> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const projects = await prisma.project.findMany({
    where: {
      workspaceId: session.workspaceId,
      deletedAt: null,
      OR: [
        { title: { contains: query.q, mode: "insensitive" } },
        { sourceUrl: { contains: query.q, mode: "insensitive" } },
        { sourceAuthor: { contains: query.q, mode: "insensitive" } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: PROJECT_SEARCH_LIMIT,
    select: {
      id: true,
      title: true,
      sourceType: true,
      status: true,
      sourceAuthor: true,
      sourcePlatform: true,
      createdAt: true,
    },
  });

  return projects.map((project) => ({
    ...project,
    createdAt: project.createdAt.toISOString(),
  }));
}
