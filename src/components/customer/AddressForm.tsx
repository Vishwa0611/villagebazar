"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Field, Input, Select } from "@/components/ui";
import { LocationPicker } from "@/components/customer/LocationPicker";

/** Manual address entry. Coordinates come from GPS or from the picked village (for people without accurate GPS). */
export function AddressForm({ onSaved }: { onSaved: () => void }) {
  const { loc, setLoc, detectGps, user } = useApp();
  const { data } = useApi<{ localities: { name: string; lat: number; lng: number }[] }>("localities");
  const [f, setF] = useState({ label: "Home", line1: "", landmark: "", village: "", city: "", pincode: "", contactPhone: user?.phone ?? "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setErr(""); setBusy(true);
    try {
      await api("addresses", { body: { ...f, landmark: f.landmark || undefined, village: f.village || undefined, city: f.city || undefined, pincode: f.pincode || undefined, contactPhone: f.contactPhone || undefined, lat: loc.lat, lng: loc.lng } });
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <div>📍 Delivery point: <b>{loc.label}</b></div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn size="sm" variant="secondary" onClick={() => detectGps().catch((e) => setErr(e.message))}>Use GPS</Btn>
          <Select aria-label="Pick village" className="!w-auto !py-1.5 text-sm" value="" onChange={(e) => { const l = data?.localities.find((x) => x.name === e.target.value); if (l) { setLoc({ lat: l.lat, lng: l.lng, label: l.name }); setF((p) => ({ ...p, village: l.name })); } }}>
            <option value="">Or pick village…</option>{data?.localities.map((l) => <option key={l.name}>{l.name}</option>)}
          </Select>
          <Btn size="sm" variant="ghost" onClick={() => setMapOpen((open) => !open)} aria-expanded={mapOpen}>{mapOpen ? "Hide map" : "Search or pin exact location"}</Btn>
        </div>
        {mapOpen && <LocationPicker value={loc} localities={data?.localities ?? []} onChange={setLoc} />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label"><Select value={f.label} onChange={set("label")}><option>Home</option><option>Work</option><option>Other</option></Select></Field>
        <Field label="Contact number"><Input inputMode="numeric" maxLength={10} value={f.contactPhone} onChange={set("contactPhone")} /></Field>
      </div>
      <Field label="House / street / full address"><Input value={f.line1} onChange={set("line1")} placeholder="House no., street, ward" /></Field>
      <Field label="Landmark (helps the driver)"><Input value={f.landmark} onChange={set("landmark")} placeholder="Near temple, school, etc." /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Village"><Input value={f.village} onChange={set("village")} /></Field>
        <Field label="Town / city"><Input value={f.city} onChange={set("city")} /></Field>
        <Field label="PIN code"><Input inputMode="numeric" maxLength={6} value={f.pincode} onChange={set("pincode")} /></Field>
      </div>
      {err && <Alert>{err}</Alert>}
      <Btn loading={busy} disabled={f.line1.trim().length < 3} onClick={save} className="w-full">Save address</Btn>
    </div>
  );
}
