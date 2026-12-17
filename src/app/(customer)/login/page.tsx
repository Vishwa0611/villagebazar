"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, useApi } from "@/lib/client";
import { safeInternalPath } from "@/lib/safe-redirect";
import { useApp, type User } from "@/components/providers";
import { Alert, Btn, Card, Field, Input } from "@/components/ui";

const HOME: Record<string, string> = { CUSTOMER: "/", SHOPKEEPER: "/shop", DELIVERY_PARTNER: "/driver", ADMIN: "/admin", SUPER_ADMIN: "/admin" };

function LoginForm() {
  const sp = useSearchParams();
  const router = useRouter();
  const { login, t, user, logout } = useApp();
  const as = sp.get("as") ?? "customer";
  const role = as === "shop" ? "SHOPKEEPER" : as === "driver" ? "DELIVERY_PARTNER" : undefined;
  const nextPath = sp.get("next");
  const registerType = as === "shop" ? "shop" : as === "driver" ? "driver" : "customer";
  const registerHref = `/register?type=${registerType}${nextPath ? `&next=${encodeURIComponent(nextPath)}` : ""}`;
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cfg = useApi<{ demo: boolean }>("config");
  const title = as === "shop" ? "Shopkeeper login" : as === "driver" ? "Delivery partner login" : as === "admin" ? "Admin login" : "Customer login";

  async function sendOtp() {
    setErr(""); setBusy(true);
    try { const r = await api<{ devOtp?: string }>("auth/request-otp", { body: { phone } }); setDevOtp(r.devOtp ?? null); setStep("otp"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function verify() {
    setErr(""); setBusy(true);
    try {
      const r = await api<{ token: string; user: User }>("auth/verify-otp", { body: { phone, otp, role, mode: "login" } });
      login(r.token, r.user);
      router.replace(safeInternalPath(sp.get("next"), window.location.origin) || HOME[r.user.role]);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const demo = [["Customer", "9000000010", "customer"], ["Shopkeeper", "9000000021", "shop"], ["Driver", "9000000031", "driver"], ["Admin", "9000000001", "admin"]];

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-extrabold">{title}</h1>
      {user && <Alert kind="info">You are logged in as {user.name ?? user.phone} ({user.role.replace("_", " ").toLowerCase()}). <button className="font-semibold underline" onClick={logout}>{t("Logout")}</button> to use another number.</Alert>}
      <Card className="space-y-4">
        {step === "phone" ? (
          <>
            <Field label={t("Enter mobile number")} hint="We will send a 6-digit OTP"><Input inputMode="numeric" maxLength={10} autoFocus value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} placeholder="98XXXXXXXX" /></Field>
            <Btn size="lg" className="w-full" loading={busy} disabled={phone.length !== 10} onClick={sendOtp}>{t("Send OTP")}</Btn>
          </>
        ) : (
          <>
            <div className="text-sm text-slate-600">OTP sent to +91 {phone}. <button className="font-semibold text-emerald-700" onClick={() => setStep("phone")}>Change</button></div>
            {devOtp && <Alert kind="warn">Demo mode: SMS is not connected. Your OTP is <b className="text-lg">{devOtp}</b> <button className="ml-2 font-semibold underline" onClick={() => setOtp(devOtp)}>Fill</button></Alert>}
            <Field label="6-digit OTP"><Input inputMode="numeric" maxLength={6} autoFocus value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} /></Field>
            <Btn size="lg" className="w-full" loading={busy} disabled={otp.length !== 6} onClick={verify}>{t("Verify OTP")}</Btn>
          </>
        )}
        {err && <Alert>{err}</Alert>}
      </Card>
      {as === "admin"
        ? <p className="text-center text-sm text-slate-600">Admin accounts are provisioned by the platform owner.</p>
        : <p className="text-center text-sm text-slate-600">New to Village Kart? <Link className="font-semibold text-emerald-700 underline" href={registerHref}>Create an account</Link></p>}
      {cfg.data?.demo && (
        <Card className="text-sm">
          <div className="mb-2 font-semibold">Demo accounts (test build)</div>
          <div className="flex flex-wrap gap-2">{demo.map(([l, p, a]) => <button key={p} onClick={() => { setPhone(p); setStep("phone"); router.replace(`/login?as=${a}${sp.get("next") ? `&next=${encodeURIComponent(sp.get("next")!)}` : ""}`); }} className="rounded-lg border px-3 py-1.5 hover:bg-slate-50">{l} · {p}</button>)}</div>
          <div className="mt-2 text-xs text-slate-500">Driver 9000000032 has unpaid dues (blocked). Driver 9000000033 and shop 9000000025 await admin approval.</div>
        </Card>
      )}
    </div>
  );
}
export default function LoginPage() { return <Suspense><LoginForm /></Suspense>; }
