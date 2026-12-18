import { dateToSerial } from "@/lib/time";
import { breakSecsWithin } from "./break-time";

const DAY = 86_400;

interface Timed {
  id: string;
  name: string;
  date: string;
  startSecs: number | null;
  endSecs: number | null;
  hours: number | null;
}

/**
 * Jam yang dikreditkan bila satu orang mengerjakan beberapa hal sekaligus (multi task): tiap potongan waktu yang
 * tumpang tindih dibagi rata ke pekerjaan yang berjalan di potongan itu, jadi waktu yang sama tidak terhitung dua
 * kali dan jumlah per orang sama dengan waktu nyatanya. Pekerjaan tanpa tumpang tindih tidak berubah sama sekali.
 *
 * Hanya pekerjaan yang sudah punya jam selesai yang ikut dihitung; yang masih berjalan belum punya jam.
 * Hasilnya: id → jam kredit (dua desimal), hanya untuk pekerjaan yang jamnya berubah.
 */
export function creditOverlap(entries: readonly Timed[]): Map<string, number> {
  const result = new Map<string, number>();
  const byPerson = new Map<string, { id: string; from: number; to: number; date: string }[]>();
  for (const e of entries) {
    if (e.startSecs === null || e.endSecs === null || e.hours === null) continue;
    const from = dateToSerial(e.date) * DAY + e.startSecs;
    const to = dateToSerial(e.date) * DAY + e.endSecs + (e.endSecs < e.startSecs ? DAY : 0);
    // Per orang per hari: daftar kecil, jadi hitungannya ringan walau riwayat panjang.
    const key = `${e.name}|${e.date}`;
    const list = byPerson.get(key) ?? [];
    list.push({ id: e.id, from, to, date: e.date });
    byPerson.set(key, list);
  }

  for (const list of byPerson.values()) {
    if (list.length < 2) continue;
    const credit = new Map<string, number>(list.map((x) => [x.id, 0]));
    const day = dateToSerial(list[0]!.date) * DAY;
    const date = list[0]!.date;
    const shared = new Set<string>();
    const cuts = [...new Set(list.flatMap((x) => [x.from, x.to]))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i]!, cuts[i + 1]!];
      const active = list.filter((x) => x.from <= a && x.to >= b);
      if (active.length > 1) active.forEach((x) => shared.add(x.id));
      // Jam istirahat tidak dikreditkan ke siapa pun.
      const length = Math.max(0, b - a - breakSecsWithin(date, a - day, b - day));
      for (const x of active) credit.set(x.id, credit.get(x.id)! + length / active.length);
    }
    // Yang tidak bersinggungan dengan pekerjaan lain tetap memakai jam aslinya.
    for (const id of shared) result.set(id, Math.round((credit.get(id)! / 3600) * 100) / 100);
  }
  return result;
}
