import { AppShell } from "@/components/AppShell";
import { ChangePinForm } from "@/components/AuthForms";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ganti PIN" };

export default async function ChangePinPage() {
  const user = await requireUser({ allowPinChange: true });
  return (
    <AppShell user={user} active="today">
      <div className="page-head">
        <div>
          <h1>Ganti PIN</h1>
          <p>PIN dipakai untuk masuk dan menandai siapa yang mencatat setiap pekerjaan.</p>
        </div>
      </div>
      <div style={{ maxWidth: 420 }}>
        <ChangePinForm forced={user.mustChangePin} />
      </div>
    </AppShell>
  );
}
