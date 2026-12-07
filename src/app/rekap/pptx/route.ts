import { requireManager } from "@/lib/auth";
import { toPptx } from "@/export/pptx";
import { buildReport } from "../model";

export const dynamic = "force-dynamic";

/** Unduh laporan Rekap sebagai PowerPoint (.pptx) bertema template perusahaan. */
export async function GET(request: Request): Promise<Response> {
  await requireManager();
  const params = new URL(request.url).searchParams;
  const model = await buildReport({
    periode: params.get("periode") ?? undefined,
    tanggal: params.get("tanggal") ?? undefined,
    bulan: params.get("bulan") ?? undefined,
    tahun: params.get("tahun") ?? undefined,
  });
  const file = await toPptx(model);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": `attachment; filename="${model.filename}.pptx"`,
      "Cache-Control": "no-store",
    },
  });
}
