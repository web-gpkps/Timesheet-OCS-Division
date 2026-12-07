/**
 * PENGINGAT EMAIL AGENDA - Timesheet OCS Division (Google Apps Script)
 *
 * Berjalan di dalam Google Sheet (bukan di Vercel), jadi tidak membebani Vercel dan tidak butuh
 * Admin IT Gapura. Email dikirim dari akun Google pemilik skrip ke alamat Outlook di tab Akun (kolom I).
 * Cara pasang: lihat docs/PANDUAN-PENGINGAT.md.
 *
 * Aturan pengingat (keputusan user 2026-12-07), hanya di HARI KERJA, satu email ringkasan per orang:
 *   - Agenda satu tanggal   : H-2, H-1, dan Hari-H (dihitung hari kerja; kolom Pengingat, default "H-2,H-1,H").
 *   - Agenda berperiode     : SEKALI, pada hari kerja pertama periode (Mulai < Tenggat; kolom Pengingat "Sekali").
 *   - Kegiatan rutin mingguan : SEKALI per pekan, pada hari kerja pertama pekan (dari tab Kegiatan, Frekuensi = Mingguan).
 *   - Selesai/Batal tidak diingatkan. Kolom Pengingat "-" = tanpa email. Tidak ada email untuk agenda terlambat
 *     (terlihat merah di dashboard).
 *
 * Fungsi penting:
 *   kirimUjiCoba()          kirim contoh email SEKARANG untuk TANGGAL_UJI ke ALAMAT_UJI (aman, jalankan dulu)
 *   pasangTrigger()         pasang jadwal harian pukul JAM_KIRIM WIB
 *   kirimPengingatHarian()  yang dipanggil trigger (sekali per hari; tidak dobel bila terpanggil ulang)
 */

var KONFIG = {
  URL_APLIKASI: "https://timesheet-ocs-division.vercel.app",
  NAMA_PENGIRIM: "Timesheet OCS - Customer Service Division",
  // Pengirim WAJIB akun ini. Jika skrip tidak berjalan sebagai akun ini dan alamat ini bukan alias "Kirim sebagai"
  // di Gmail pemilik skrip, pengiriman DIBATALKAN (tidak pernah terkirim dari akun lain).
  PENGIRIM: "isi-alamat-pengirim@contoh.id",
  // Selama diisi, SEMUA email dialihkan ke alamat ini (mode uji). Kosongkan ('') agar terkirim ke penerima sebenarnya.
  ALAMAT_UJI: "isi-alamat-uji@contoh.id",
  // Tanggal contoh untuk kirimUjiCoba() (pilih hari yang ada pengingatnya; 4 Jan 2027 = hari kerja pertama tahun 2027).
  TANGGAL_UJI: "2027-01-04",
  JAM_KIRIM: 7,
  ZONA: "Asia/Jakarta",
  TAB: { jadwal: "Jadwal", libur: "Libur", pegawai: "Pegawai", akun: "Akun", kegiatan: "Kegiatan", log: "Log Aktivitas" }
};

// ───────────────────────────── Logika murni (diuji di Node) ─────────────────────────────

var HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
var BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

function parseIso_(s) {
  var p = String(s).split("-");
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
}
function toIso_(d) { return d.toISOString().slice(0, 10); }
function addDays_(s, n) { var d = parseIso_(s); d.setUTCDate(d.getUTCDate() + n); return toIso_(d); }
function weekday_(s) { return parseIso_(s).getUTCDay(); }
function isWorkday_(s, hol) { var w = weekday_(s); return w !== 0 && w !== 6 && !hol[s]; }
function nextWorkday_(s, hol) { while (!isWorkday_(s, hol)) s = addDays_(s, 1); return s; }
function prevWorkday_(s, hol) { while (!isWorkday_(s, hol)) s = addDays_(s, -1); return s; }
/** Tanggal `n` hari kerja sebelum `s` (n = 0 berarti hari kerja `s` itu sendiri). */
function workdaysBefore_(s, n, hol) {
  var d = prevWorkday_(s, hol);
  for (var i = 0; i < n; i++) d = prevWorkday_(addDays_(d, -1), hol);
  return d;
}
function weekMonday_(s) { return addDays_(s, -((weekday_(s) + 6) % 7)); }
function formatTanggal_(s) {
  var p = String(s).split("-");
  return HARI[weekday_(s)] + ", " + (+p[2]) + " " + BULAN[+p[1] - 1] + " " + p[0];
}
function formatSingkat_(s) {
  var p = String(s).split("-");
  return (+p[2]) + " " + BULAN[+p[1] - 1].slice(0, 3) + " " + p[0];
}
function isOpen_(status) { return status === "Belum" || status === "Berjalan" || status === "Tunda"; }

/** Kata kunci Penanggung jawab: "Division Head", "Analyst", atau nama lengkap (dipisah ;). */
function ownedBy_(owners, person) {
  var tokens = String(owners || "").split(";");
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i].trim().toLowerCase();
    if (!t) continue;
    if (t === "division head" || t === "head") { if (/head/i.test(person.jabatan)) return true; }
    else if (t === "analyst") { if (/analyst/i.test(person.jabatan)) return true; }
    else if (t === String(person.name).toLowerCase()) return true;
  }
  return false;
}

/** "H-2,H-1,H" -> [2,1,0]. */
function parseOffsets_(text) {
  var out = [];
  String(text || "").split(",").forEach(function (tok) {
    var m = /^\s*h\s*(?:-\s*(\d+))?\s*$/i.exec(tok);
    if (m) out.push(m[1] ? +m[1] : 0);
  });
  return out.length ? out : [2, 1, 0];
}

/** Rutin mingguan untuk satu orang (kelompok "Div. Head" hanya untuk Division Head). */
function weeklyRoutines_(kegiatan, person) {
  var isHead = /head/i.test(person.jabatan);
  return kegiatan.filter(function (k) {
    return k.frequency === "Mingguan" && (isHead || !/div\.?\s*head/i.test(k.group));
  });
}

/**
 * Pengingat untuk satu orang pada hari `today`.
 *  -> { offsets: [{agenda, offset}], sekali: [agenda], rutin: [kegiatan] }
 */
function remindersFor_(agendas, person, today, hol, kegiatan) {
  var out = { offsets: [], sekali: [], rutin: [] };
  if (!isWorkday_(today, hol)) return out;
  agendas.forEach(function (a) {
    if (!isOpen_(a.status) || !ownedBy_(a.owners, person)) return;
    var r = String(a.reminder || "").trim();
    if (r === "-") return;
    var period = a.start < a.due;
    var mode = /sekali/i.test(r) ? "sekali" : /^h/i.test(r) ? "offset" : (period ? "sekali" : "offset");
    if (mode === "sekali") {
      if (today === nextWorkday_(a.start, hol)) out.sekali.push(a);
    } else {
      parseOffsets_(r).forEach(function (k) {
        if (today === workdaysBefore_(a.due, k, hol)) out.offsets.push({ agenda: a, offset: k });
      });
    }
  });
  out.offsets.sort(function (x, y) { return x.offset - y.offset || x.agenda.due.localeCompare(y.agenda.due); });
  if (today === nextWorkday_(weekMonday_(today), hol)) out.rutin = weeklyRoutines_(kegiatan, person);
  return out;
}

function esc_(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function offsetLabel_(k) { return k === 0 ? "Hari ini (H)" : k === 1 ? "Besok (H-1)" : "Lusa (H-" + k + ")"; }

/** Susun email ringkasan; null bila tidak ada yang perlu diingatkan. */
function buildDigest_(person, rem, today, urlAplikasi) {
  var total = rem.offsets.length + rem.sekali.length + rem.rutin.length;
  if (!total) return null;
  var text = ["Halo " + person.name.split(" ")[0] + ",", "", "Pengingat agenda Customer Service Division (OCS) untuk " + formatTanggal_(today) + ":", ""];
  var html = ["<p>Halo " + esc_(person.name.split(" ")[0]) + ",</p>", "<p>Pengingat agenda Customer Service Division (OCS) untuk <b>" + esc_(formatTanggal_(today)) + "</b>:</p>"];

  function section(title, lines) {
    if (!lines.length) return;
    text.push(title.toUpperCase());
    html.push('<h3 style="margin:16px 0 6px;font-size:14px;color:#1B5E47">' + esc_(title) + "</h3><ul style=\"margin:0;padding-left:18px\">");
    lines.forEach(function (l) {
      text.push("- " + l.text);
      html.push("<li style=\"margin:4px 0\"><b>" + esc_(l.title) + "</b><br><span style=\"color:#555\">" + esc_(l.meta) + "</span></li>");
    });
    text.push("");
    html.push("</ul>");
  }
  [0, 1, 2, 3].forEach(function (k) {
    section(offsetLabel_(k), rem.offsets.filter(function (o) { return o.offset === k; }).map(function (o) {
      var meta = "Tenggat " + formatTanggal_(o.agenda.due) + (o.agenda.sub ? " | " + o.agenda.sub : "");
      return { title: o.agenda.title, meta: meta, text: o.agenda.title + " (" + meta + ")" };
    }));
  });
  section("Agenda berperiode dimulai hari ini", rem.sekali.map(function (a) {
    var meta = formatSingkat_(a.start) + " - " + formatSingkat_(a.due) + (a.sub ? " | " + a.sub : "");
    return { title: a.title, meta: meta, text: a.title + " (" + meta + ")" };
  }));
  section("Rutin minggu ini (diingatkan sekali sepekan)", rem.rutin.map(function (k) {
    return { title: k.name, meta: k.description, text: k.name + ": " + k.description };
  }));
  text.push("Buka dashboard: " + urlAplikasi, "", "Email otomatis dari Timesheet OCS. Jangan dibalas.");
  html.push('<p><a href="' + esc_(urlAplikasi) + '">Buka dashboard Timesheet OCS</a></p><p style="color:#888;font-size:12px">Email otomatis dari Timesheet OCS. Jangan dibalas.</p>');
  return {
    subject: "[Timesheet OCS] Pengingat agenda - " + formatTanggal_(today) + " (" + total + ")",
    text: text.join("\n"),
    html: "<div style=\"font-family:Arial,sans-serif;font-size:14px;color:#222\">" + html.join("") + "</div>",
    count: total
  };
}

// ───────────────────────────── Membaca Sheet (hanya di Apps Script) ─────────────────────────────

function sel_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
  var t = String(v == null ? "" : v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : "";
}

function bacaData_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = ss.getSpreadsheetTimeZone();
  var T = KONFIG.TAB;
  function nilai(tab, rng) {
    var sh = ss.getSheetByName(tab);
    if (!sh) throw new Error("Tab '" + tab + "' tidak ditemukan.");
    return sh.getRange(rng).getValues();
  }
  var jadwal = nilai(T.jadwal, "A2:P" + Math.max(2, ss.getSheetByName(T.jadwal).getLastRow())).map(function (r) {
    var due = sel_(r[2], tz);
    return {
      id: String(r[0]).trim(), start: sel_(r[1], tz) || due, due: due, title: String(r[4]).trim(), sub: String(r[6]).trim(),
      owners: String(r[9]).trim(), status: String(r[10]).trim() || "Belum", reminder: String(r[14]).trim()
    };
  }).filter(function (a) { return a.id && a.due; });

  var hol = {};
  nilai(T.libur, "A5:C44").forEach(function (r) { var d = sel_(r[0], tz); if (d) hol[d] = String(r[1]); });

  var akun = {};
  nilai(T.akun, "A2:I" + Math.max(2, ss.getSheetByName(T.akun).getLastRow())).forEach(function (r) {
    var n = String(r[0]).trim();
    if (n) akun[n.toLowerCase()] = { aktif: String(r[7]).trim().toUpperCase() !== "TIDAK", email: String(r[8] || "").trim() };
  });
  var people = [];
  nilai(T.pegawai, "A5:D12").forEach(function (r) {
    var name = String(r[1]).trim();
    if (!name) return;
    var a = akun[name.toLowerCase()];
    if (a && a.aktif && a.email) people.push({ name: name, jabatan: String(r[2]).trim(), email: a.email });
  });

  var kegiatan = nilai(T.kegiatan, "A5:E73").filter(function (r) { return String(r[0]).trim(); }).map(function (r) {
    return { name: String(r[0]).trim(), code: String(r[1]).trim(), group: String(r[2]).trim(), description: String(r[3]).trim() || String(r[0]).trim(), frequency: String(r[4]).trim() };
  });
  return { jadwal: jadwal, hol: hol, people: people, kegiatan: kegiatan, ss: ss };
}

// ───────────────────────────── Pengiriman ─────────────────────────────

function hariIniWib_() { return Utilities.formatDate(new Date(), KONFIG.ZONA, "yyyy-MM-dd"); }

/** Kembalikan "akun" bila skrip berjalan sebagai PENGIRIM, "alias" bila PENGIRIM alias Gmail; selain itu lempar galat. */
function pastikanPengirim_() {
  var want = KONFIG.PENGIRIM.toLowerCase();
  var me = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
  if (me === want) return "akun";
  var aliases = GmailApp.getAliases().map(function (a) { return a.toLowerCase(); });
  if (aliases.indexOf(want) >= 0) return "alias";
  throw new Error("Pengiriman dibatalkan: skrip berjalan sebagai " + (me || "(tidak diketahui)") + ", bukan " + KONFIG.PENGIRIM +
    ". Pasang skrip dari akun " + KONFIG.PENGIRIM + " atau tambahkan alamat itu sebagai alias 'Kirim sebagai' di Gmail pemilik skrip.");
}

function kirimEmail_(to, subject, digest, mode) {
  if (mode === "alias") {
    GmailApp.sendEmail(to, subject, digest.text, { htmlBody: digest.html, name: KONFIG.NAMA_PENGIRIM, from: KONFIG.PENGIRIM, replyTo: KONFIG.PENGIRIM });
  } else {
    MailApp.sendEmail({ to: to, subject: subject, body: digest.text, htmlBody: digest.html, name: KONFIG.NAMA_PENGIRIM, replyTo: KONFIG.PENGIRIM });
  }
}

function kirimUntukTanggal_(today, simpanTanda) {
  var mode = pastikanPengirim_();
  var data = bacaData_();
  var terkirim = [];
  data.people.forEach(function (p) {
    var digest = buildDigest_(p, remindersFor_(data.jadwal, p, today, data.hol, data.kegiatan), today, KONFIG.URL_APLIKASI);
    if (!digest) return;
    var to = KONFIG.ALAMAT_UJI || p.email;
    var subject = (KONFIG.ALAMAT_UJI ? "[UJI untuk " + p.name + "] " : "") + digest.subject;
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error("Kuota email harian habis.");
    kirimEmail_(to, subject, digest, mode);
    terkirim.push(p.name + " -> " + to + " (" + digest.count + ")");
    try {
      var log = data.ss.getSheetByName(KONFIG.TAB.log);
      if (log) log.appendRow([Utilities.formatDate(new Date(), KONFIG.ZONA, "yyyy-MM-dd HH:mm:ss"), "Apps Script", "Pengingat", p.name, subject]);
    } catch (e) { /* log gagal tidak boleh menghentikan pengiriman */ }
  });
  if (simpanTanda) PropertiesService.getScriptProperties().setProperty("terakhirKirim", today);
  Logger.log(today + ": " + (terkirim.length ? terkirim.join("; ") : "tidak ada pengingat"));
  return terkirim;
}

/** Dipanggil trigger harian. Hanya sekali per hari. */
function kirimPengingatHarian() {
  var today = hariIniWib_();
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("terakhirKirim") === today) { Logger.log("Sudah dikirim hari ini."); return; }
  kirimUntukTanggal_(today, true);
}

/** Uji: kirim contoh sekarang untuk TANGGAL_UJI. Tidak menandai 'sudah dikirim hari ini'. */
function kirimUjiCoba() {
  if (!KONFIG.ALAMAT_UJI) throw new Error("Isi KONFIG.ALAMAT_UJI dulu supaya uji coba tidak terkirim ke penerima sebenarnya.");
  var hasil = kirimUntukTanggal_(KONFIG.TANGGAL_UJI, false);
  SpreadsheetApp.getActive().toast(hasil.length ? hasil.join("\n") : "Tidak ada pengingat pada " + KONFIG.TANGGAL_UJI, "Uji pengingat", 10);
}

/** Pasang jadwal harian (jalankan sekali). Zona waktu proyek harus Asia/Jakarta (Project Settings). */
function pasangTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "kirimPengingatHarian") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("kirimPengingatHarian").timeBased().everyDays(1).atHour(KONFIG.JAM_KIRIM).create();
  Logger.log("Trigger harian dipasang pukul " + KONFIG.JAM_KIRIM + ":00.");
}

function hapusTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "kirimPengingatHarian") ScriptApp.deleteTrigger(t);
  });
}

// Untuk pengujian di Node (tidak berpengaruh di Apps Script).
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    isWorkday_: isWorkday_, nextWorkday_: nextWorkday_, prevWorkday_: prevWorkday_, workdaysBefore_: workdaysBefore_,
    weekMonday_: weekMonday_, ownedBy_: ownedBy_, parseOffsets_: parseOffsets_, remindersFor_: remindersFor_,
    buildDigest_: buildDigest_, formatTanggal_: formatTanggal_, weeklyRoutines_: weeklyRoutines_
  };
}
