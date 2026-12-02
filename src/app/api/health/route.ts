import { transportKind } from "@/sheets";
import { evidenceUploadStatus } from "@/drive/evidence";

export const dynamic = "force-dynamic";

/** Public, and deliberately shows only which backends are configured — no data, no secrets. */
export async function GET() {
  return Response.json({
    ok: true,
    transport: transportKind(),
    driveUpload: evidenceUploadStatus().ready,
  });
}
