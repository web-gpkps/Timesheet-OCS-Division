export interface SwrCellOptions<T> {
  /** Selama lebih muda dari ini, nilai dipakai apa adanya. */
  ttlMs: number;
  /** Antara `ttlMs` dan ini, nilai lama dikembalikan seketika sambil disegarkan di latar. Lebih tua dari ini: menunggu. */
  staleMs: number;
  /**
   * `cold`: belum ada nilai (awal, atau sesudah `invalidate`), boleh memakai cache transport.
   * `refresh`: nilai sudah kedaluwarsa, harus dibaca ulang dari sumbernya.
   */
  load: (mode: "cold" | "refresh") => Promise<T>;
  now?: () => number;
  background?: (task: Promise<unknown>) => void;
  onStale?: () => void;
}

interface Held<T> {
  at: number;
  value: Promise<T>;
  refreshing?: Promise<T>;
}

/**
 * Satu nilai yang dibaca dari Sheets dan dipakai bersama (data master). Aturannya sama dengan baca halaman
 * di `CachingTransport`: segar dipakai, basi dilayani seketika dengan satu penyegaran latar (single-flight),
 * permintaan yang datang saat penyegaran berjalan menunggunya, dan yang terlalu tua ditunggu.
 */
export class SwrCell<T> {
  private held?: Held<T>;
  private readonly now: () => number;

  constructor(private readonly options: SwrCellOptions<T>) {
    this.now = options.now ?? Date.now;
  }

  /** Membuang nilai sepenuhnya; penyegaran yang sedang berjalan tidak akan menulis ulang. */
  invalidate(): void {
    this.held = undefined;
  }

  read(): Promise<T> {
    const held = this.held;
    if (!held) return this.start("cold");
    const age = this.now() - held.at;
    if (age < this.options.ttlMs) return held.value;
    if (held.refreshing) return held.refreshing;
    if (age < this.options.staleMs) {
      this.refresh(held);
      return held.value;
    }
    return this.start("refresh");
  }

  private start(mode: "cold" | "refresh"): Promise<T> {
    const held: Held<T> = { at: this.now(), value: this.options.load(mode) };
    this.held = held;
    held.value.catch(() => {
      if (this.held === held) this.held = undefined;
    });
    return held.value;
  }

  private refresh(held: Held<T>): void {
    const startedAt = this.now();
    const refreshing = this.options.load("refresh");
    held.refreshing = refreshing;
    this.options.onStale?.();
    const settled = refreshing.then(
      (value) => {
        if (this.held === held) this.held = { at: startedAt, value: Promise.resolve(value) };
      },
      () => {
        if (this.held === held) held.refreshing = undefined;
      },
    );
    this.options.background?.(settled);
  }
}
