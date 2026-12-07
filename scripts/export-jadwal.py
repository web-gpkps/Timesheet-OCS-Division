"""
Menyusun jadwal agenda 2027 untuk tab "Jadwal" dari berkas resmi di
docs/Data Jadwal Planning Bulanan/Jadwal Fix/ lalu menulis dua berkas JSON (lokal saja, di-gitignore):

  docs/jadwal-2027.json              -> dibaca scripts/import-jadwal.ts (menulis ke Google Sheet)
  src/fixtures/jadwal-fixture.json   -> dibaca mode offline (SHEETS_TRANSPORT=memory)

    python scripts/export-jadwal.py

Aturan (keputusan user 2026-12-07):
  - Dasar = tab "Agenda To-Do 2027" di Rencana kerja OCS 2027.xlsx (207 baris).
  - Forum CX bulanan (butir 41) DIGANTI oleh 12 baris "Forum CX Gapura": tanggal 25, digeser ke hari
    kerja berikutnya bila akhir pekan / libur (mengikuti Excel; PDF Jadwal CX Forum disesuaikan).
  - Review KPI semesteran (butir 43) DIGANTI oleh jadwal KPI bertanda tangan Direktur Operasi
    (nama berawalan "KPI"). Butir 2 (evaluasi VMS & KPI) digabung dengan evaluasi tahunan KPI.
  - Agenda berperiode multi-bulan (butir 8, 32, 33, 46) digabung menjadi satu baris Mulai-Tenggat.
  - Tenggat satu tanggal yang jatuh di akhir pekan / libur dimundurkan ke hari kerja sebelumnya.
"""
import datetime as dt
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / "docs" / "Data Jadwal Planning Bulanan" / "Jadwal Fix"
RK = FIX / "Rencana kerja OCS 2027.xlsx"
MASTER = ROOT / "src" / "fixtures" / "master-fixture.json"
OUT_DOCS = ROOT / "docs" / "jadwal-2027.json"
OUT_FIXTURE = ROOT / "src" / "fixtures" / "jadwal-fixture.json"

D = dt.date
HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]
MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]

HEADER = [
    "ID", "Mulai", "Tenggat", "Kode", "Agenda", "Bab", "Sub kegiatan", "Output / Bukti",
    "PIC (jabatan)", "Penanggung jawab", "Status", "Tanggal selesai", "Link evidence",
    "Catatan", "Pengingat", "Sumber",
]

master = json.loads(MASTER.read_text(encoding="utf-8"))
HOL = {D.fromisoformat(l[0][:10]): l[1] for l in master["libur"] if str(l[0]).startswith("2027")}
KEGIATAN = {k[1]: k[0] for k in master["kegiatan"]}  # kode -> nama


def work(d):
    return d.weekday() < 5 and d not in HOL


def prev_work(d):
    while not work(d):
        d -= dt.timedelta(1)
    return d


def next_work(d):
    while not work(d):
        d += dt.timedelta(1)
    return d


def why_off(d):
    if d in HOL:
        return HOL[d].split(" (")[0]
    return "akhir pekan"


def tgl_id(d):
    return f"{d.day} {BULAN[d.month - 1]}"


# butir Rencana Kerja -> kode di tab Kegiatan
KODE = {
    1: "K32", 2: "K32", 3: "K32", 4: "K32", 5: "K39", 6: "K40",
    7: "K24", 8: "K24", 9: "K24", 10: "K24", 11: "K24", 12: "K25",
    13: "K14", 14: "K12", 15: "K13", 16: "K15", 17: "K11",
    18: "K05", 19: "K06", 20: "K07", 21: "K10", 22: "K08", 23: "K27", 24: "K27",
    25: "K16", 26: "K18", 27: "K19", 28: "K20", 29: "K22", 30: "K21",
    31: "K23", 32: "K26", 33: "K26",
    34: "K36", 35: "K36", 36: "K37", 37: "K35", 38: "K09", 39: "K38",
    40: "K28", 41: "K29", 42: "K30", 43: "K31", 44: "K33",
    45: "K41", 46: "K42", 47: "K43", 48: "K34",
}
for k, v in KODE.items():
    assert v in KEGIATAN, f"kode {v} (butir {k}) tidak ada di tab Kegiatan"

MERGE = {8, 32, 33, 46}  # satu pekerjaan berperiode beberapa bulan berurutan
DROP = {41, 43}  # digantikan oleh jadwal Forum CX dan jadwal KPI bertanda tangan


def penanggung_jawab(pic, butir):
    if butir == 37:  # instruktur Uplifting = Division Head (ABK) + Analyst
        return "Division Head; Analyst"
    t = pic.lower()
    head = bool(re.search(r"\bhead\b", t))
    rest = re.sub(r"ocs oao head|ocs head|\bhead\b", " ", t)
    analyst = bool(re.search(r"staf ocs|analis|oao|\bocs\b", rest))
    out = []
    if head:
        out.append("Division Head")
    if analyst:
        out.append("Analyst")
    return "; ".join(out) or "Division Head"


wb = openpyxl.load_workbook(RK, data_only=True)
ws_plan = wb["Rencana Kerja 2027"]
ws_todo = wb["Agenda To-Do 2027"]

plan = {}  # nama kegiatan -> info
bab = ""
for r in ws_plan.iter_rows(min_row=3, values_only=True):
    if isinstance(r[0], (int, float)):
        plan[str(r[1]).strip()] = dict(
            butir=int(r[0]), bab=bab, output=str(r[3] or ""), pic=str(r[4] or ""), frek=str(r[5] or ""),
        )
    elif r[0] and not r[1]:
        bab = str(r[0]).strip()

todo = []
for r in ws_todo.iter_rows(min_row=3, values_only=True):
    if isinstance(r[0], int):
        name = str(r[4]).strip()
        assert name in plan, f"agenda tidak ada di Rencana Kerja: {name}"
        todo.append(dict(bulan=str(r[1]), tenggat=r[2].date(), name=name, **plan[name]))
assert len(todo) == 207, len(todo)

rows = []


def add(id_, mulai, tenggat, kode, agenda, bab_, sub, output, pic, pj, catatan, pengingat, sumber):
    rows.append([
        id_, mulai.isoformat(), tenggat.isoformat(), kode, agenda, bab_, sub, output, pic, pj,
        "Belum", "", "", catatan, pengingat, sumber,
    ])


# ── Rencana Kerja (kecuali butir yang diganti / digabung) ────────────────────────
by_butir = {}
for t in todo:
    by_butir.setdefault(t["butir"], []).append(t)

for butir, items in sorted(by_butir.items()):
    if butir in DROP or butir == 2:
        continue
    first = items[0]
    kode = KODE[butir]
    sub = KEGIATAN[kode]
    pj = penanggung_jawab(first["pic"], butir)
    agenda = first["name"]
    if butir == 44:
        agenda += " (termasuk laporan hasil evaluasi KPI CX)"
    sumber = f"RK {butir}" + (" + KPI 8" if butir == 44 else "")
    if butir in MERGE:
        ten = prev_work(items[-1]["tenggat"])
        mulai = next_work(D(2027, items[0]["tenggat"].month, 1))
        add(f"J27-b{butir:02d}-{mulai:%Y%m%d}", mulai, ten, kode, agenda, first["bab"], sub, first["output"],
            first["pic"], pj, f"Periode {MONTH_ABBR[items[0]['tenggat'].month - 1]}-{MONTH_ABBR[items[-1]['tenggat'].month - 1]} 2027",
            "Sekali", sumber)
        continue
    for t in items:
        ten = prev_work(t["tenggat"])
        note = ""
        if ten != t["tenggat"]:
            note = f"Tenggat semula {tgl_id(t['tenggat'])} ({why_off(t['tenggat'])}); dimundurkan ke hari kerja sebelumnya"
        add(f"J27-b{butir:02d}-{ten:%Y%m%d}", ten, ten, kode, agenda, t["bab"], sub, t["output"], t["pic"], pj,
            note, "H-2,H-1,H", sumber)

# ── Forum CX Gapura: tanggal 25, digeser ke hari kerja berikutnya ─────────────────
BAB8 = "8. KPI, Pelaporan & Review"
forum_dates = []
for mo in range(1, 13):
    plan_d = D(2027, mo, 25)
    f = next_work(plan_d)
    forum_dates.append(f)
    note = "Sesuai jadwal baku (tgl 25)" if f == plan_d else f"Digeser dari {HARI[plan_d.weekday()]}, {tgl_id(plan_d)} ({why_off(plan_d)})"
    add(f"J27-forum-{mo:02d}", f, f, "K29", "Forum CX Gapura", BAB8, "Forum CX",
        "Undangan; daftar hadir; bahan paparan; MoM", "OCS Head; Analyst OCS", "Division Head; Analyst", note,
        "H-2,H-1,H", "Forum CX (butir 41)")

# ── Jadwal Evaluasi KPI CX 2027 (bertanda tangan Direktur Operasi) ───────────────
KPI = [
    ("kpi2", D(2027, 4, 12), D(2027, 4, 16), "K31", "KPI — Review KPI CX Triwulan I (Jan–Mar)", BAB8,
     "Notulen review + daftar hadir", "OCS Head", "Division Head", "", "KPI 2"),
    ("kpi3", D(2027, 7, 12), D(2027, 7, 23), "K31", "KPI — Evaluasi KPI CX Semester I (Jan–Jun) dan revisi target bila ada pemicu", BAB8,
     "Notulen evaluasi: daftar perubahan KPI", "OCS Head, HC", "Division Head", "", "KPI 3"),
    ("kpi4", D(2027, 7, 26), D(2027, 7, 30), "K31", "KPI — Pengesahan revisi KPI tengah tahun (bila diperlukan)", BAB8,
     "Nota Dinas / KPI revisi disahkan", "OCS Head", "Division Head", "Hanya bila ada pemicu revisi KPI", "KPI 4"),
    ("kpi5", D(2027, 10, 11), D(2027, 10, 15), "K31", "KPI — Review KPI CX Triwulan III (Jul–Sep)", BAB8,
     "Notulen review + daftar hadir", "OCS Head", "Division Head", "", "KPI 5"),
    ("kpi6", D(2027, 10, 18), D(2027, 10, 29), "K32", "KPI — Evaluasi tahunan KPI CX 2027 bersama evaluasi Visi, Misi & Strategi CX (kumpul bahan, F-OCS-05-01, workshop)",
     "1. Strategi & Tata Kelola CX", "F-OCS-05-01: notulen workshop", "OCS Head, Staf OCS", "Division Head; Analyst", "", "RK 2 + KPI 6"),
    ("kpi7", D(2027, 11, 1), D(2027, 12, 15), "K32", "KPI — Usulan dan pengesahan KPI CX 2028 (masuk RKAP 2028)", BAB8,
     "Nota Dinas: KPI CX 2028 disahkan", "OCS Head, UP", "Division Head", "", "KPI 7"),
]
for key, a, b, kode, agenda, bab_, output, pic, pj, note, sumber in KPI:
    add(f"J27-{key}", a, b, kode, agenda, bab_, "KPI CX", output, pic, pj, note, "Sekali", sumber)

rows.sort(key=lambda r: (r[2], r[1], r[0]))
ids = [r[0] for r in rows]
assert len(ids) == len(set(ids)), "ID ganda"

payload = {"header": HEADER, "rows": rows}
text = json.dumps(payload, ensure_ascii=False, indent=1)
OUT_DOCS.write_text(text, encoding="utf-8")
OUT_FIXTURE.write_text(text, encoding="utf-8")

single = sum(1 for r in rows if r[1] == r[2])
print(f"{len(rows)} agenda ({single} satu tanggal, {len(rows) - single} berperiode) -> {OUT_DOCS.name}, {OUT_FIXTURE.name}")
shifted = sum(1 for r in rows if r[13].startswith("Tenggat semula"))
print(f"{shifted} tenggat dimundurkan karena akhir pekan/libur")
for d in forum_dates:
    print(" forum", d, HARI[d.weekday()])
sys.exit(0)
