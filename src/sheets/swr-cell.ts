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
  /**
   * Identitas request yang sedang berjalan (objek yang sama untuk semua pemanggil dalam satu request, `undefined`
   * bila tidak diketahui). Pemanggil dari request yang memulai penyegaran tetap mendapat nilai lama yang sama,
   * bukan menunggu penyegarannya sendiri; request lain menunggu.
   */
  scope?: () => object | undefined;
  background?: (task: Promise<unknown>) => void;
  onStale?: () => void;
  /**
   * Boleh melayani nilai lama (antara `ttlMs` dan `staleMs`) untuk request ini? Tidak diberikan: boleh.
   * Bila tidak boleh, request menunggu data segar dan tidak pernah menerima nilai lama.
   */
  allowStale?: () => boolean | Promise<boolean>;
  /**
   * Waktu pembacaan data sebenarnya bagi sebuah nilai (mis. bila Google gagal dan nilai dibangun dari cadangan).
   * Umur nilai dihitung dari sini, jadi cadangan tidak dianggap baru dan batas kebasian tidak memanjang.
   */
  bornAt?: (value: T) => number | undefined;
}

interface Held<T> {
  /** Waktu pembacaan data; hanya bisa mundur (cadangan lebih tua dari saat pemuatan dimulai). */
  at: number;
  value: Promise<T>;
  refreshing?: Promise<T>;
  refreshedFor?: object;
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
    if (held && this.now() - held.at < this.options.ttlMs) return held.value;
    const allow = this.options.allowStale?.() ?? true;
    return typeof allow === "boolean" ? this.readExpired(allow) : allow.then((ok) => this.readExpired(ok));
  }

  /** Belum ada nilai, atau sudah lewat `ttlMs`. Keadaan dibaca ulang karena `allowStale` bisa asinkron. */
  private readExpired(allowStale: boolean): Promise<T> {
    const held = this.held;
    if (!held) return this.start("cold");
    const age = this.now() - held.at;
    if (age < this.options.ttlMs) return held.value;
    const scope = this.options.scope?.();
    if (held.refreshing) {
      return allowStale && scope !== undefined && scope === held.refreshedFor ? held.value : held.refreshing;
    }
    if (allowStale && age < this.options.staleMs) {
      this.refresh(held, scope);
      return held.value;
    }
    return this.start("refresh");
  }

  private start(mode: "cold" | "refresh"): Promise<T> {
    const held: Held<T> = { at: this.now(), value: this.options.load(mode) };
    this.held = held;
    held.value.then(
      (value) => {
        if (this.held === held) held.at = this.bornAt(value, held.at);
      },
      () => {
        if (this.held === held) this.held = undefined;
      },
    );
    return held.value;
  }

  private bornAt(value: T, startedAt: number): number {
    const born = this.options.bornAt?.(value);
    return born === undefined ? startedAt : Math.min(startedAt, born);
  }

  private refresh(held: Held<T>, scope: object | undefined): void {
    const startedAt = this.now();
    const refreshing = this.options.load("refresh");
    held.refreshing = refreshing;
    held.refreshedFor = scope;
    this.options.onStale?.();
    const settled = refreshing.then(
      (value) => {
        if (this.held === held) this.held = { at: this.bornAt(value, startedAt), value: Promise.resolve(value) };
      },
      () => {
        if (this.held === held) held.refreshing = undefined;
      },
    );
    this.options.background?.(settled);
  }
}
