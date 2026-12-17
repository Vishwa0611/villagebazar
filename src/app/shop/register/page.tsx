"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, uploadFile, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Field, Input, Select, Textarea } from "@/components/ui";

export default function ShopRegister() {
  const router = useRouter();
  const { user, detectGps, loc } = useApp();
  const cats = useApi<{ categories: { id: string; name: string }[] }>("categories");
  const [f, setF] = useState({ ownerName: user?.name ?? "", email: "", businessDetails: "", gstin: "", name: "", categoryId: "", phone: user?.phone ?? "", address: "", village: "", city: "", pincode: "", description: "", opensAt: "08:00", closesAt: "21:00" });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [photo, setPhoto] = useState("");
  const [docs, setDocs] = useState<{ type: string; fileUrl: string }[]>([]);
  const [docType, setDocType] = useState("ID proof (Aadhaar/Voter)");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    setErr(""); setBusy(true);
    try {
      const { ownerName, email, businessDetails, gstin, ...shop } = f;
      if (!pos) throw new Error("Please set your shop's GPS location");
      await api("shop/register", { body: { ownerName, email, businessDetails: businessDetails || undefined, gstin: gstin || undefined, shop: { ...shop, ...pos, photoUrl: photo || undefined, pincode: shop.pincode || undefined, description: shop.description || undefined, village: shop.village || undefined, city: shop.city || undefined }, documents: docs } });
      router.replace("/shop/profile");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold">Register your shop</h1>
      <Alert kind="info">After you submit, our team verifies your shop. It becomes visible to customers only after admin approval.</Alert>
      <Card className="space-y-3">
        <h2 className="font-bold">Owner</h2>
        <Field label="Owner name"><Input value={f.ownerName} onChange={set("ownerName")} /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Email (optional)"><Input type="email" value={f.email} onChange={set("email")} /></Field><Field label="GSTIN (optional)"><Input value={f.gstin} onChange={set("gstin")} /></Field></div>
        <Field label="Business details (optional)"><Textarea rows={2} value={f.businessDetails} onChange={set("businessDetails")} placeholder="Years in business, licences, etc." /></Field>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Shop</h2>
        <Field label="Shop name"><Input value={f.name} onChange={set("name")} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category"><Select value={f.categoryId} onChange={set("categoryId")}><option value="">Select…</option>{cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Shop mobile number"><Input inputMode="numeric" maxLength={10} value={f.phone} onChange={set("phone")} /></Field>
        </div>
        <Field label="Shop address"><Input value={f.address} onChange={set("address")} /></Field>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Village"><Input value={f.village} onChange={set("village")} /></Field><Field label="Town / city"><Input value={f.city} onChange={set("city")} /></Field><Field label="PIN"><Input inputMode="numeric" maxLength={6} value={f.pincode} onChange={set("pincode")} /></Field></div>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Opens at"><Input type="time" value={f.opensAt} onChange={set("opensAt")} /></Field><Field label="Closes at"><Input type="time" value={f.closesAt} onChange={set("closesAt")} /></Field></div>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={set("description")} /></Field>
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <div className="font-semibold">Shop GPS location {pos ? <span className="text-emerald-700">✓ {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}</span> : <span className="text-red-600">required</span>}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn size="sm" variant="secondary" onClick={() => detectGps().then((l) => setPos({ lat: l.lat, lng: l.lng })).catch((e) => setErr(e.message))}>📍 Use GPS (stand in your shop)</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setPos({ lat: loc.lat, lng: loc.lng })}>Use selected area ({loc.label})</Btn>
          </div>
        </div>
        <Field label="Shop photo"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { try { setPhoto(await uploadFile(file)); } catch (x) { setErr((x as Error).message); } } }} />{photo && <span className="text-sm text-emerald-700">✓ uploaded</span>}</Field>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Verification documents</h2>
        <div className="flex flex-wrap gap-2"><Select className="!w-auto" value={docType} onChange={(e) => setDocType(e.target.value)}>{["ID proof (Aadhaar/Voter)", "PAN card", "Shop licence / GST", "Address proof", "Drug licence (medical)"].map((d) => <option key={d}>{d}</option>)}</Select>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { try { const fileUrl = await uploadFile(file, "document"); setDocs([...docs, { type: docType, fileUrl }]); } catch (x) { setErr((x as Error).message); } e.target.value = ""; } }} /></div>
        {docs.map((d, i) => <div key={i} className="text-sm text-emerald-700">✓ {d.type}</div>)}
        <div className="text-xs text-slate-500">JPG, PNG, WebP or PDF up to 5 MB. Documents are private (only you and the admin team).</div>
      </Card>
      {err && <Alert>{err}</Alert>}
      <Btn size="lg" className="w-full" loading={busy} disabled={!f.name || !f.categoryId || !f.address || f.phone.length !== 10 || f.ownerName.length < 2} onClick={submit}>Submit for approval</Btn>
    </div>
  );
}
