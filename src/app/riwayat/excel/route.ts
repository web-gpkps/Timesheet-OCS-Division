import { toXlsx } from "@/export/xlsx";
import { requireUser } from "@/lib/auth";
import { jakartaNow } from "@/lib/time";
import { loadHistory } from "../data";

export const dynamic = "force-dynamic";

/** Unduh Riwayat (sesuai filter bulan, nama, status) sebagai berkas Excel. Hak lihat sama seperti halaman Riwayat. */
export async function GET(request: Request): Promise<Response> {
  const user = await requireUser();
  const params = new URL(request.url).searchParams;
  const data = await loadHistory(user, {
    bulan: params.get("bulan") ?? undefined,
    nama: params.get("nama") ?? undefined,
    status: params.get("status") ?? undefined,
  });
  const file = await toXlsx({
    rows: data.rows,
    people: data.people.map((p) => p.name),
    month: data.month,
    person: data.person,
    status: data.status,
    now: jakartaNow(),
  });
  const who = data.person ? `-${data.person.split(" ")[0]!.replace(/[^\p{L}\p{N}]/gu, "")}` : "";
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="timesheet-ocs-${data.month}${who}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
