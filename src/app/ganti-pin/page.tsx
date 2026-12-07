import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { ChangePinForm } from "@/components/AuthForms";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ganti kata sandi" };

export default async function ChangePinPage() {
  const user = await requireUser({ allowPinChange: true });
  return (
    <AppShell user={user}>
      <div className="page-head">
        <div>
          <h1>Ganti kata sandi</h1>
          <p>Kata sandi dipakai untuk masuk dan menandai siapa yang mencatat setiap pekerjaan.</p>
        </div>
        {!user.mustChangePin && <Link href="/" className="btn small">Kembali</Link>}
      </div>
      <div style={{ maxWidth: 420 }}>
        <ChangePinForm forced={user.mustChangePin} />
      </div>
    </AppShell>
  );
}
