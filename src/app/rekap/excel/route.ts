import { requireManager } from "@/lib/auth";
import { toXlsxReport } from "@/export/xlsx-report";
import { buildReport } from "../model";

export const dynamic = "force-dynamic";

/** Unduh laporan Rekap sebagai berkas Excel (.xlsx). Hanya manajer, sama seperti halaman Rekap. */
export async function GET(request: Request): Promise<Response> {
  await requireManager();
  const params = new URL(request.url).searchParams;
  const model = await buildReport({
    periode: params.get("periode") ?? undefined,
    tanggal: params.get("tanggal") ?? undefined,
    bulan: params.get("bulan") ?? undefined,
    tahun: params.get("tahun") ?? undefined,
  });
  const file = await toXlsxReport(model);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${model.filename}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
