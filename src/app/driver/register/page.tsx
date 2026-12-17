"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, uploadFile } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Field, Input, Select } from "@/components/ui";

export default function DriverRegister() {
  const router = useRouter();
  const { user } = useApp();
  const [f, setF] = useState({ fullName: user?.name ?? "", vehicleType: "Motorcycle", vehicleNumber: "", licenceNumber: "", address: "", upiId: "", bankAccountNumber: "", bankIfsc: "" });
  const [photo, setPhoto] = useState("");
  const [docs, setDocs] = useState<{ type: string; fileUrl: string }[]>([]);
  const [docType, setDocType] = useState("Driving licence");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const motor = f.vehicleType !== "Bicycle";
  async function submit() {
    setBusy(true); setErr("");
    try {
      await api("driver/register", { body: { ...f, vehicleNumber: f.vehicleNumber || undefined, licenceNumber: f.licenceNumber || undefined, upiId: f.upiId || undefined, bankAccountNumber: f.bankAccountNumber || undefined, bankIfsc: f.bankIfsc || undefined, photoUrl: photo || undefined, documents: docs } });
      router.replace("/driver");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Become a delivery partner</h1>
      <Alert kind="info">Admin must approve your documents before you can go online.</Alert>
      <Card className="space-y-3">
        <Field label="Full name"><Input value={f.fullName} onChange={set("fullName")} /></Field>
        <Field label="Vehicle type"><Select value={f.vehicleType} onChange={set("vehicleType")}>{["Bicycle", "Motorcycle", "Scooter", "E-rickshaw", "Auto", "Other"].map((v) => <option key={v}>{v}</option>)}</Select></Field>
        {motor && <><Field label="Vehicle registration number"><Input value={f.vehicleNumber} onChange={(e) => setF({ ...f, vehicleNumber: e.target.value.toUpperCase() })} /></Field><Field label="Driving licence number"><Input value={f.licenceNumber} onChange={(e) => setF({ ...f, licenceNumber: e.target.value.toUpperCase() })} /></Field></>}
        <Field label="Home address"><Input value={f.address} onChange={set("address")} /></Field>
        <Field label="UPI ID (for payouts)"><Input value={f.upiId} onChange={set("upiId")} placeholder="name@bank" /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Bank account no. (optional)"><Input inputMode="numeric" value={f.bankAccountNumber} onChange={set("bankAccountNumber")} /></Field><Field label="IFSC"><Input maxLength={11} value={f.bankIfsc} onChange={(e) => setF({ ...f, bankIfsc: e.target.value.toUpperCase() })} /></Field></div>
        <Field label="Profile photo"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { try { setPhoto(await uploadFile(file)); } catch (x) { setErr((x as Error).message); } } }} />{photo && <span className="text-sm text-emerald-700">✓</span>}</Field>
        <div className="space-y-2"><div className="text-sm font-medium">Documents</div>
          <div className="flex flex-wrap gap-2"><Select className="!w-auto" value={docType} onChange={(e) => setDocType(e.target.value)}>{["Driving licence", "ID proof (Aadhaar)", "Vehicle RC", "Address proof"].map((d) => <option key={d}>{d}</option>)}</Select>
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { try { const fileUrl = await uploadFile(file, "document"); setDocs([...docs, { type: docType, fileUrl }]); } catch (x) { setErr((x as Error).message); } e.target.value = ""; } }} /></div>
          {docs.map((d, i) => <div key={i} className="text-sm text-emerald-700">✓ {d.type}</div>)}</div>
        {err && <Alert>{err}</Alert>}
        <Btn size="lg" className="w-full" loading={busy} disabled={f.fullName.length < 2 || f.address.length < 5} onClick={submit}>Submit for approval</Btn>
      </Card>
    </div>
  );
}
