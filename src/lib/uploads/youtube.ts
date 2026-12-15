import "server-only";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getYouTubeAccessToken } from "@/lib/uploads/youtube-auth";

const YOUTUBE_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=resumable";

/**
 * Initiate a resumable YouTube upload to the fluxAi channel. Returns the
 * upload session URL from the `Location` header. The client then PUTs the
 * video bytes directly to that URL.
 */
export async function initiateYouTubeUpload({
  fileName,
  mimeType,
  fileSize,
}: {
  fileName: string;
  mimeType: string;
  fileSize: number;
}): Promise<string> {
  const correlationId = createCorrelationId();
  const accessToken = await getYouTubeAccessToken();

  const metadata = {
    snippet: {
      title: fileName,
      description: "Uploaded via fluxAi",
    },
    status: {
      privacyStatus: "private",
      selfDeclaredMadeForKids: false,
    },
  };

  const response = await fetch(YOUTUBE_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": mimeType,
      "X-Upload-Content-Length": String(fileSize),
    },
    body: JSON.stringify(metadata),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    logEvent("error", "YouTube upload initiation failed", {
      correlationId,
      action: "uploads.youtube.initiate",
      status: response.status,
      body,
    });
    throw new Error(`YouTube upload failed: ${response.status}`);
  }

  const location = response.headers.get("Location");
  if (!location) {
    throw new Error("YouTube did not return an upload session URL.");
  }

  return location;
}
