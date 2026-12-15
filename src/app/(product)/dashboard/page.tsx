import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { AnalyticsView } from "@/components/workspace/views/analytics-view";
import { AssetsView } from "@/components/workspace/views/assets-view";
import { DashboardView } from "@/components/workspace/views/dashboard-view";
import { EditorView } from "@/components/workspace/views/editor-view";
import { ScheduledPostsView } from "@/components/workspace/views/scheduled-posts-view";
import { SettingsView } from "@/components/workspace/views/settings-view";
import { getSessionContext } from "@/lib/auth/session";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import {
  parseWorkspaceView,
  WORKSPACE_VIEW_META,
  type WorkspaceView,
} from "@/lib/workspace/views";
import { getDashboardShellData } from "@/server/services/dashboard-service";
import {
  getAnalyticsPageData,
  getAssetsPageData,
  getEditorPageData,
  getScheduledPostsPageData,
  getSettingsPageData,
} from "@/server/services/workspace-pages-service";

interface DashboardPageProps {
  searchParams: Promise<{ view?: string | string[] }>;
}

interface WorkspaceShellData {
  user: {
    name: string | null;
    email: string;
  };
  workspace: {
    name: string;
  };
  plan: {
    name: string;
  };
  credits: {
    availableBalance: number;
  };
}

interface WorkspaceViewContent {
  data: WorkspaceShellData;
  content: ReactNode;
}

async function loadWorkspaceView(
  view: WorkspaceView,
  csrfToken: string
): Promise<WorkspaceViewContent> {
  switch (view) {
    case "dashboard": {
      const data = await getDashboardShellData();
      return { data, content: <DashboardView data={data} /> };
    }
    case "editor": {
      const data = await getEditorPageData();
      return { data, content: <EditorView data={data} /> };
    }
    case "scheduled-posts": {
      const data = await getScheduledPostsPageData();
      return { data, content: <ScheduledPostsView data={data} /> };
    }
    case "analytics": {
      const data = await getAnalyticsPageData();
      return { data, content: <AnalyticsView data={data} /> };
    }
    case "assets": {
      const data = await getAssetsPageData();
      return {
        data,
        content: <AssetsView data={data} csrfToken={csrfToken} />,
      };
    }
    case "settings": {
      const data = await getSettingsPageData();
      return { data, content: <SettingsView data={data} /> };
    }
    default: {
      const exhaustive: never = view;
      throw new Error(`Unsupported workspace view: ${String(exhaustive)}`);
    }
  }
}

export async function generateMetadata({
  searchParams,
}: DashboardPageProps): Promise<Metadata> {
  const view = parseWorkspaceView((await searchParams).view) ?? "dashboard";
  const meta = WORKSPACE_VIEW_META[view];

  return buildSeoMetadata({
    title: meta.title,
    description: meta.description,
    path: "/dashboard",
    indexable: false,
  });
}

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/");
  }

  const view = parseWorkspaceView((await searchParams).view);
  if (!view) {
    redirect("/dashboard");
  }

  const csrfToken = await getCsrfTokenForPage();
  const { data, content } = await loadWorkspaceView(view, csrfToken);

  return (
    <DashboardShell
      workspaceName={data.workspace.name}
      planName={data.plan.name}
      availableCredits={data.credits.availableBalance}
      userName={session.name}
      userEmail={session.email}
      userImage={session.image}
      emailVerified={session.emailVerified !== null}
      csrfToken={csrfToken}
      activeView={view}
    >
      {content}
    </DashboardShell>
  );
}
