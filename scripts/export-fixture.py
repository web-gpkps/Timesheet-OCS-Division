"""Reads the manager's workbook and writes src/fixtures/master-fixture.json
(Pegawai, Kegiatan, Libur, ABK standards) for offline/local mode.

Usage:  python scripts/export-fixture.py "docs/time sheet ocs 2027 final.xlsx"
"""
import json
import sys
import warnings
from datetime import datetime, date

warnings.filterwarnings("ignore")
import openpyxl

path = sys.argv[1] if len(sys.argv) > 1 else "docs/time sheet ocs 2027 final.xlsx"
wb = openpyxl.load_workbook(path, data_only=True)


def iso(v):
    if isinstance(v, (datetime, date)):
        return v.strftime("%Y-%m-%d")
    return v


pegawai = []
for r in range(5, 13):
    nama = wb["Pegawai"].cell(r, 2).value
    pegawai.append(
        [
            wb["Pegawai"].cell(r, 2).value or "",
            wb["Pegawai"].cell(r, 3).value or "",
            wb["Pegawai"].cell(r, 4).value if nama else "",
        ]
    )

kegiatan = []
for r in range(5, 74):
    row = [wb["Kegiatan"].cell(r, c).value for c in range(1, 6)]
    if row[0]:
        kegiatan.append([x if x is not None else "" for x in row])

kelompok = [
    wb["Kegiatan"].cell(r, 7).value
    for r in range(5, 20)
    if wb["Kegiatan"].cell(r, 7).value
]

libur = []
for r in range(5, 45):
    d = wb["Libur"].cell(r, 1).value
    if d:
        libur.append([iso(d), wb["Libur"].cell(r, 2).value or "", wb["Libur"].cell(r, 3).value or ""])

abk = {}
ld = wb["Laporan Direksi"]
for r in range(29, 38):
    abk[ld.cell(r, 2).value] = ld.cell(r, 6).value

out = {"pegawai": pegawai, "kegiatan": kegiatan, "kelompok": kelompok, "libur": libur, "abk": abk}
with open("src/fixtures/master-fixture.json", "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("pegawai", len([p for p in pegawai if p[0]]), "kegiatan", len(kegiatan), "libur", len(libur), "abk", len(abk))
