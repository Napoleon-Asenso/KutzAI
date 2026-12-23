import { claimJob } from "@/claim";
import { handleIngestUrl } from "@/handlers/ingest-url";
import { logEvent, createCorrelationId } from "@/lib/logger";

const POLL_INTERVAL_MS = 5000;

async function processJob(job: {
  id: string;
  workspaceId: string;
  projectId?: string;
  type: string;
  input: unknown;
}): Promise<void> {
  switch (job.type) {
    case "INGEST_URL":
      await handleIngestUrl(job as {
        id: string;
        workspaceId: string;
        projectId: string;
        input: { url: string; assetId: string; projectId: string; mimeType: string; kind: "video" | "audio" };
      });
      break;
    default:
      logEvent("warn", "Unknown job type, skipping", {
        jobId: job.id,
        type: job.type,
        action: "worker",
      });
  }
}

async function runLoop(): Promise<void> {
  const correlationId = createCorrelationId();

  logEvent("info", "Worker starting", {
    correlationId,
    action: "worker",
  });

  while (true) {
    try {
      const job = await claimJob();
      if (job) {
        try {
          await processJob(job);
          logEvent("info", "Job succeeded", {
            correlationId,
            jobId: job.id,
            type: job.type,
            action: "worker",
          });
        } catch (error) {
          logEvent("error", "Job failed", {
            correlationId,
            jobId: job.id,
            type: job.type,
            errorName: error instanceof Error ? error.name : "UnknownError",
            action: "worker",
          });
          // Job will be retried based on attempts/maxAttempts in claimJob
          // via stale lease reclamation
        }
      } else {
        // No jobs available, wait before polling again
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    } catch (error) {
      logEvent("error", "Worker loop error", {
        correlationId,
        errorName: error instanceof Error ? error.name : "UnknownError",
        action: "worker",
      });
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
}

// Handle graceful shutdown
process.on("SIGTERM", () => {
  logEvent("info", "Worker shutting down (SIGTERM)", { action: "worker" });
  process.exit(0);
});

process.on("SIGINT", () => {
  logEvent("info", "Worker shutting down (SIGINT)", { action: "worker" });
  process.exit(0);
});

runLoop().catch((error) => {
  logEvent("error", "Worker fatal error", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    action: "worker",
  });
  process.exit(1);
});
