/** Alamat internal (tidak pernah dikirimi email) untuk akun Supabase Auth seorang pegawai. */
export function authEmailFor(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
  return `${slug || "pengguna"}@ocs.timesheet.internal`;
}
