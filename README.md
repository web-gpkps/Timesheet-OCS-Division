# Timesheet OCS Division

Website pencatatan jam kerja harian Customer Service Division (OCS), PT Gapura Angkasa. Tiap orang menekan **Mulai** dan **Selesai**; server mencatat jamnya sehingga waktu kerja terukur, bisa dipertanggungjawabkan, dan langsung menjadi bahan laporan. Basis datanya Google Sheets rancangan manager; bukti kerja disimpan di Google Drive.

Panduan setup (service account, OAuth Drive, Vercel) bersifat internal dan disimpan terpisah, tidak ada di repo ini. Nilai konfigurasi: lihat `.env.example`.

## Cara kerja data

| Aksi di web | Yang terjadi di Google |
|---|---|
| Buka halaman | Baca `Input Harian`, `To Do`, `Pegawai`, `Kegiatan`, `Libur`, `Akun` |
| Mulai / Selesai | Tulis satu baris `Input Harian` (A–F, H–J dan kolom bantu P–U). Kolom rumus G dan K–O **tidak pernah ditulis**; sheet menghitungnya sendiri |
| Koreksi / isi terlewat | Tulis ulang baris yang sama; alasan, waktu, dan penulis masuk `Log Aktivitas` |
| Hapus | Isian baris dikosongkan (baris dan rumus tetap); isi lama tersimpan di `Log Aktivitas` |
| Upload foto / dokumen | Browser mengirim file langsung ke Drive (sesi resumable yang dibuka server atas nama pemilik folder); server memverifikasi lalu menambahkan link ke kolom **Link evidence** (satu link per baris, tidak menimpa) |

Tanggal dan jam ditulis sebagai **angka serial** (bukan teks) karena rumus rekap manager memakai `SUMIFS` pada tanggal dan `MONTH()`.

## Peran

| Peran | Melihat | Mengubah |
|---|---|---|
| Division Head | Semua pekerjaan tim, Riwayat, Rekap/Laporan | Hanya miliknya sendiri (tanpa Pengaturan) |
| Admin Analyst | Semua | Semua, plus Pengaturan (akun, pegawai, kegiatan, libur) |
| Analyst | Dirinya dan sesama Analyst (termasuk Admin Analyst); **tidak** melihat Division Head | Hanya miliknya |

## Perintah

```powershell
npm run dev            # http://localhost:3000
npm run build
npm run typecheck
npm test               # unit test (waktu, validasi, laporan, bukti, akses)
npm run setup-sheet    # menyiapkan tab/kolom/akun di Google Sheet (sekali, aman diulang)
npm run authorize-drive
```

> Folder proyek memuat tanda `&`, sehingga skrip npm memanggil `node node_modules/...` langsung. Jangan diganti ke `next dev` biasa.

## Struktur

```
src/domain   aturan murni: waktu, validasi, laporan (rumus workbook), akses, tipe bukti
src/sheets   transport Google Sheets (nyata) dan memori (offline); gabung pembacaan kembar
src/data     bacaan/tulisan per tabel: entries, todos, accounts, master, admin, log
src/drive    upload resumable ke Drive sebagai pemilik folder
src/app      halaman: Hari ini, Riwayat, Rekap, Pengaturan, Login; actions.ts; api/evidence
scripts      setup-sheet, authorize-drive, export-fixture
```
