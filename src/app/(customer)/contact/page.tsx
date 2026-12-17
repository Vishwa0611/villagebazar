"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Field, Input, Textarea } from "@/components/ui";

export default function ContactPage() {
  const { user } = useApp();
  const cfg = useApi<{ supportPhone: string; platformName: string }>("config");
  const [f, setF] = useState({ name: "", phone: "", message: "" });
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true); setMsg(null);
    try {
      if (user) await api("support/tickets", { body: { subject: `Message from ${f.name || user.name || "customer"}`, message: f.message } });
      else await api("contact", { body: f });
      setMsg({ k: "success", t: "Thank you! Our team will get back to you." }); setF({ name: "", phone: "", message: "" });
    } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-extrabold">Contact us</h1>
      <p className="text-slate-600">Help line: <b>{cfg.data?.supportPhone ?? "…"}</b> (9 AM – 8 PM). Write to us below for order or payment problems.</p>
      <Card className="space-y-3">
        {!user && <><Field label="Your name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Registered mobile number" hint="Use the number you log in with"><Input inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} /></Field></>}
        <Field label="Message"><Textarea rows={4} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
        {msg && <Alert kind={msg.k}>{msg.t}</Alert>}
        <Btn loading={busy} disabled={f.message.length < 5} onClick={send}>Send message</Btn>
      </Card>
    </div>
  );
}
