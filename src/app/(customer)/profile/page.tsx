"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Empty, Field, Input, Loading, fmtDate } from "@/components/ui";
import { AddressForm } from "@/components/customer/AddressForm";
import type { Address } from "@/components/customer/types";

export default function ProfilePage() {
  const { user, authLoading, t, logout, lang, setLang, refreshUser } = useApp();
  const addr = useApi<{ addresses: Address[] }>(user ? "addresses" : null);
  const notes = useApi<{ notifications: { id: string; title: string; body: string; createdAt: string; readAt: string | null }[]; unread: number }>(user ? "notifications" : null, { interval: 15000 });
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  if (authLoading) return <Loading />;
  if (!user) return <Empty icon="🔒"><Link href="/login?next=/profile"><Btn>{t("Login")}</Btn></Link></Empty>;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold">{t("Profile")}</h1>
      <Card className="space-y-3">
        <div className="text-sm text-slate-500">+91 {user.phone} · {user.role.replace("_", " ")}</div>
        <Field label="Name"><Input value={name ?? user.name ?? ""} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex items-center gap-2"><span className="text-sm font-medium">{t("Language")}:</span>
          {(["en", "hi"] as const).map((l) => <button key={l} onClick={() => { setLang(l); void api("me", { method: "PATCH", body: { language: l } }).catch(() => {}); }} className={`rounded-lg px-3 py-1 text-sm font-semibold ${lang === l ? "bg-emerald-600 text-white" : "bg-slate-200"}`}>{l === "en" ? "English" : "हिन्दी"}</button>)}</div>
        <div className="flex gap-2">
          <Btn disabled={!name || name === user.name} onClick={async () => { await api("me", { method: "PATCH", body: { name } }); await refreshUser(); setMsg("Saved"); }}>{t("Save")}</Btn>
          <Btn variant="ghost" onClick={logout}>{t("Logout")}</Btn>
          <Link href="/orders"><Btn variant="secondary">{t("Order history")}</Btn></Link>
        </div>
        {msg && <Alert kind="success">{msg}</Alert>}
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">{t("Saved addresses")}</h2>
        {addr.data?.addresses.map((a) => (
          <div key={a.id} className="flex items-start justify-between gap-2 rounded-xl border p-3 text-sm">
            <div><b>{a.label}</b>{a.isDefault && <span className="ml-2 rounded bg-emerald-100 px-1.5 text-xs text-emerald-800">Default</span>}<div>{a.line1}</div><div className="text-slate-500">{[a.village, a.city, a.pincode].filter(Boolean).join(", ")}</div></div>
            <Btn size="sm" variant="ghost" onClick={async () => { await api(`addresses/${a.id}`, { method: "DELETE" }); await addr.reload(); }}>{t("Delete")}</Btn>
          </div>
        ))}
        {adding ? <AddressForm onSaved={async () => { setAdding(false); await addr.reload(); }} /> : <Btn variant="secondary" onClick={() => setAdding(true)}>+ {t("Add new address")}</Btn>}
      </Card>
      <Card className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="font-bold">Notifications {notes.data && notes.data.unread > 0 && <span className="rounded-full bg-red-600 px-2 text-xs text-white">{notes.data.unread}</span>}</h2>
          <Btn size="sm" variant="ghost" onClick={async () => { await api("notifications/read", { method: "POST", body: {} }); await notes.reload(); }}>Mark all read</Btn></div>
        {notes.data?.notifications.length === 0 && <div className="text-sm text-slate-500">No notifications yet.</div>}
        {notes.data?.notifications.slice(0, 15).map((n) => <div key={n.id} className={`rounded-lg p-2 text-sm ${n.readAt ? "" : "bg-emerald-50"}`}><b>{n.title}</b><div>{n.body}</div><div className="text-xs text-slate-400">{fmtDate(n.createdAt)}</div></div>)}
      </Card>
    </div>
  );
}
