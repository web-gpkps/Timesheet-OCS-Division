/**
 * Timesheet OCS: memberi tahu aplikasi saat Sheet diedit, supaya UI web ikut berubah dalam hitungan detik.
 *
 * Cara pasang (sekali, di Sheet database: Ekstensi > Apps Script):
 *   1. Tempel berkas ini. Ganti APP_URL di bawah dengan alamat aplikasi (tanpa garis miring di akhir).
 *   2. Project Settings > Script properties > tambahkan SYNC_PING_SECRET = rahasia "ping" (minimal 24 karakter;
 *      SAMA dengan env SYNC_PING_SECRET di Vercel). JANGAN menulis rahasia di kode.
 *   3. Jalankan fungsi `pasangTrigger` sekali dan setujui izin.
 *
 * Keamanan: rahasia ini hanya boleh memicu "baca baris yang disebut lalu gabungkan" (jenis hint/ping). Ia tidak bisa
 * menjalankan rekonsiliasi penuh atau membaca data. Skrip hanya mengirim NAMA TAB dan NOMOR BARIS, tidak ada isi sel.
 *
 * Penghematan: edit dikumpulkan dan dikirim sekali per ~10 detik (debounce). Tulisan oleh aplikasi sendiri lewat API tidak
 * memicu onEdit, jadi tidak ada putaran balik.
 */
const APP_URL = "https://timesheet-ocs-division.vercel.app";
const TAB_DICERMIN = [
  "Input Harian", "Pegawai", "Kegiatan", "Libur", "Laporan Direksi", "To Do", "Jadwal", "Rutin Selesai",
];
const JEDA_KIRIM_MS = 10 * 1000;

function pasangTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const h = t.getHandlerFunction();
    if (h === "saatDiedit" || h === "saatBerubah" || h === "kirimAntrean") ScriptApp.deleteTrigger(t);
  });
  const ss = SpreadsheetApp.getActive();
  ScriptApp.newTrigger("saatDiedit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("saatBerubah").forSpreadsheet(ss).onChange().create();
}

function saatDiedit(e) {
  if (!e || !e.range) return;
  const tab = e.range.getSheet().getName();
  if (TAB_DICERMIN.indexOf(tab) < 0) return;
  const awal = e.range.getRow();
  const akhir = awal + e.range.getNumRows() - 1;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const antrean = JSON.parse(props.getProperty("antrean") || "{}");
    const lama = antrean[tab];
    antrean[tab] = lama ? [Math.min(lama[0], awal), Math.max(lama[1], akhir), lama[2] || 0] : [awal, akhir, 0];
    props.setProperty("antrean", JSON.stringify(antrean));
    jadwalkanKirim_();
  } finally {
    lock.releaseLock();
  }
}

// Sisip/hapus baris atau kolom: nomor baris bergeser, jadi cukup menandai; cron menjalankan rekonsiliasi penuh.
function saatBerubah(e) {
  if (!e || (e.changeType !== "INSERT_ROW" && e.changeType !== "REMOVE_ROW" && e.changeType !== "INSERT_COLUMN" && e.changeType !== "REMOVE_COLUMN")) return;
  kirim_({ kind: "ping" });
}

function jadwalkanKirim_() {
  const sudah = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === "kirimAntrean"; });
  if (!sudah) ScriptApp.newTrigger("kirimAntrean").timeBased().after(JEDA_KIRIM_MS).create();
}

function kirimAntrean() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  let antrean = {};
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === "kirimAntrean") ScriptApp.deleteTrigger(t);
    });
    const props = PropertiesService.getScriptProperties();
    antrean = JSON.parse(props.getProperty("antrean") || "{}");
    props.deleteProperty("antrean");
  } finally {
    lock.releaseLock();
  }
  const ulang = {};
  Object.keys(antrean).forEach(function (tab) {
    const item = antrean[tab];
    const hasil = kirim_({ kind: "hint", tab: tab, first: item[0], last: item[1] });
    // Ditahan server (kunci/jeda): coba lagi sebentar lagi, paling banyak 6 kali; sesudah itu cron database yang menyusul.
    if (hasil && hasil.skipped && String(hasil.reason || "").indexOf("ditahan") === 0 && (item[2] || 0) < 6) {
      ulang[tab] = [item[0], item[1], (item[2] || 0) + 1];
    }
  });
  if (Object.keys(ulang).length) {
    const props = PropertiesService.getScriptProperties();
    const baru = JSON.parse(props.getProperty("antrean") || "{}");
    Object.keys(ulang).forEach(function (tab) {
      const a = ulang[tab], b = baru[tab];
      baru[tab] = b ? [Math.min(a[0], b[0]), Math.max(a[1], b[1]), a[2]] : a;
    });
    props.setProperty("antrean", JSON.stringify(baru));
    jadwalkanKirim_();
  }
}

function kirim_(isi) {
  const rahasia = PropertiesService.getScriptProperties().getProperty("SYNC_PING_SECRET");
  if (!rahasia) throw new Error("SYNC_PING_SECRET belum diisi di Script properties.");
  const respons = UrlFetchApp.fetch(APP_URL + "/api/sync", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + rahasia },
    payload: JSON.stringify(isi),
    muteHttpExceptions: true,
  });
  const kode = respons.getResponseCode();
  // 200 = diproses atau sengaja ditahan; selain itu dicatat saja (cron database tetap jadi jaring pengaman).
  if (kode !== 200) {
    console.warn("Sinkron " + JSON.stringify(isi) + " -> HTTP " + kode);
    return null;
  }
  try { return JSON.parse(respons.getContentText()); } catch (err) { return null; }
}
