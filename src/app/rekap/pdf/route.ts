import { requireManager } from "@/lib/auth";
import { toPrintHtml } from "@/export/print-html";
import { buildReport } from "../model";

export const dynamic = "force-dynamic";

/** Halaman cetak berlogo; langsung membuka dialog cetak browser untuk "Simpan sebagai PDF". */
export async function GET(request: Request): Promise<Response> {
  await requireManager();
  const params = new URL(request.url).searchParams;
  const model = await buildReport({
    periode: params.get("periode") ?? undefined,
    tanggal: params.get("tanggal") ?? undefined,
    bulan: params.get("bulan") ?? undefined,
    tahun: params.get("tahun") ?? undefined,
  });
  return new Response(toPrintHtml(model), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
