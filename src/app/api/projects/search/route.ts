import { NextResponse } from "next/server";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { WorkspaceAuthError } from "@/lib/authz/workspace";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { projectSearchQuerySchema } from "@/lib/validation/project-search";
import { searchProjects } from "@/server/services/project-search-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const correlationId = createCorrelationId();
  const { searchParams } = new URL(request.url);
  const parsed = projectSearchQuerySchema.safeParse({
    q: searchParams.get("q") ?? "",
  });

  if (!parsed.success) {
    const message =
      parsed.error.issues[0]?.message ??
      "Enter at least two characters to search projects.";

    return apiError(
      400,
      "SEARCH_QUERY_INVALID",
      message,
      "Type a project title, source URL, or author.",
      correlationId
    );
  }

  try {
    const items = await searchProjects(parsed.data);
    return NextResponse.json({ ok: true, data: { items } });
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return apiError(
        error.statusCode,
        error.code,
        error.message,
        AUTH_NEXT_ACTION,
        correlationId
      );
    }

    logEvent("error", "Project search failed", {
      correlationId,
      action: "projects.search",
      errorCode: "SEARCH_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "SEARCH_UNAVAILABLE",
      "Project search is temporarily unavailable.",
      "Try again in a moment.",
      correlationId
    );
  }
}
