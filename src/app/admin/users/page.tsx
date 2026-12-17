"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Input, Loading, Table, fmtDate } from "@/components/ui";

export default function AdminUsers() {
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  const { data, loading, reload } = useApi<{ users: { id: string; phone: string; name: string | null; role: string; status: string; createdAt: string }[] }>(`admin/users?${role ? `role=${role}&` : ""}${q ? `q=${encodeURIComponent(q)}` : ""}`);
  const [err, setErr] = useState("");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Users</h1>
      <div className="flex flex-wrap items-center gap-1">{["", "CUSTOMER", "SHOPKEEPER", "DELIVERY_PARTNER", "ADMIN", "SUPER_ADMIN"].map((r) => <button key={r} onClick={() => setRole(r)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${role === r ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{r ? r.replace("_", " ") : "All"}</button>)}
        <Input className="!w-48" placeholder="Search phone / name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {err && <Alert>{err}</Alert>}
      {loading ? <Loading /> : <Table head={["Name", "Phone", "Role", "Status", "Joined", ""]}>
        {data?.users.map((u) => <tr key={u.id}><td>{u.name ?? "–"}</td><td>{u.phone}</td><td>{u.role.replace("_", " ")}</td><td><Badge s={u.status} /></td><td>{fmtDate(u.createdAt)}</td>
          <td>{u.role !== "SUPER_ADMIN" && <Btn size="sm" variant="ghost" onClick={async () => { try { await api(`admin/users/${u.id}/status`, { method: "PATCH", body: { status: u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" } }); await reload(); } catch (e) { setErr((e as Error).message); } }}>{u.status === "ACTIVE" ? "Suspend" : "Reactivate"}</Btn>}</td></tr>)}
      </Table>}
    </div>
  );
}
