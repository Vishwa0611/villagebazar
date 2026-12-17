"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/providers";
import { useApi } from "@/lib/client";
import { Alert, Btn, Card } from "@/components/ui";
import { LocationPicker } from "@/components/customer/LocationPicker";

export default function LocationPage() {
  const { loc, setLoc, detectGps, t } = useApp();
  const router = useRouter();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = useApi<{ localities: { name: string; lat: number; lng: number; shops: number }[] }>("localities");
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold">Choose delivery location</h1>
      <Card className="space-y-3">
        <Btn size="lg" className="w-full" loading={busy} onClick={async () => { setBusy(true); setErr(""); try { await detectGps(); router.push("/"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>📍 {t("Use my GPS location")}</Btn>
        {err && <Alert kind="warn">{err}</Alert>}
        <div className="text-center text-sm text-slate-500">— or —</div>
        <div className="font-semibold">{t("Pick your village / area")}</div>
        <LocationPicker value={loc} localities={data?.localities ?? []} onChange={setLoc} />
        <p className="text-xs text-slate-500">No GPS? Search for your place or set the pin on the map, then type your full address at checkout. Delivery fee is based on distance from the shop.</p>
        <Btn size="lg" className="w-full" onClick={() => router.push("/")}>Use this delivery location</Btn>
      </Card>
    </div>
  );
}
