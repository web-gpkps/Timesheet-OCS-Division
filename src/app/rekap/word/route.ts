import { requireManager } from "@/lib/auth";
import { toDocx } from "@/export/docx";
import { buildReport } from "../model";

export const dynamic = "force-dynamic";

/** Unduh laporan Rekap sebagai berkas Word (.docx). Hanya manajer, sama seperti halaman Rekap. */
export async function GET(request: Request): Promise<Response> {
  await requireManager();
  const params = new URL(request.url).searchParams;
  const model = await buildReport({
    periode: params.get("periode") ?? undefined,
    tanggal: params.get("tanggal") ?? undefined,
    bulan: params.get("bulan") ?? undefined,
    tahun: params.get("tahun") ?? undefined,
  });
  const file = await toDocx(model);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${model.filename}.docx"`,
      "Cache-Control": "no-store",
    },
  });
}
