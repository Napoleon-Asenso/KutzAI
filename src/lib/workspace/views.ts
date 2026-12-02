import { z } from "zod";

export const WORKSPACE_VIEWS = [
  "dashboard",
  "editor",
  "scheduled-posts",
  "analytics",
  "assets",
  "settings",
] as const;

export const workspaceViewSchema = z.enum(WORKSPACE_VIEWS);

export type WorkspaceView = z.infer<typeof workspaceViewSchema>;

export interface WorkspaceViewMeta {
  title: string;
  description: string;
}

export const WORKSPACE_VIEW_META: Record<WorkspaceView, WorkspaceViewMeta> = {
  dashboard: {
    title: "Dashboard",
    description: "View and manage your fluxAi projects.",
  },
  editor: {
    title: "AI Editor",
    description: "Refine 9:16 clips with structured natural-language prompts.",
  },
  "scheduled-posts": {
    title: "Scheduled Posts",
    description: "Plan short-form release cadence and download platform-ready clips.",
  },
  analytics: {
    title: "Analytics",
    description: "Track credit usage, clip renders, and deliverables in fluxAi.",
  },
  assets: {
    title: "Assets",
    description: "Review uploaded media, rendered clips, and deliverables in fluxAi.",
  },
  settings: {
    title: "Settings",
    description: "Manage your fluxAi workspace, team, and billing settings.",
  },
};

export function getWorkspaceViewHref(view: WorkspaceView): string {
  return view === "dashboard" ? "/dashboard" : `/dashboard?view=${view}`;
}

export function parseWorkspaceView(
  value: string | string[] | undefined
): WorkspaceView | null {
  if (value === undefined) {
    return "dashboard";
  }

  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) {
    return "dashboard";
  }

  const parsed = workspaceViewSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
