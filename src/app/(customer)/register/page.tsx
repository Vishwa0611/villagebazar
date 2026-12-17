"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Btn, Card, Field, Input, Select } from "@/components/ui";
import { useApp, type User } from "@/components/providers";
import { api } from "@/lib/client";
import { safeInternalPath } from "@/lib/safe-redirect";

type RegistrationRole = "CUSTOMER" | "SHOPKEEPER" | "DELIVERY_PARTNER";
const roleFromQuery: Record<string, RegistrationRole> = {
  customer: "CUSTOMER",
  shop: "SHOPKEEPER",
  driver: "DELIVERY_PARTNER",
};

function RegistrationForm() {
  const sp = useSearchParams();
  const router = useRouter();
  const { login } = useApp();
  const [role, setRole] = useState<RegistrationRole>(roleFromQuery[sp.get("type") ?? ""] ?? "CUSTOMER");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [step, setStep] = useState<"details" | "otp">("details");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const loginHref = role === "SHOPKEEPER" ? "/login?as=shop" : role === "DELIVERY_PARTNER" ? "/login?as=driver" : "/login";

  async function sendOtp() {
    setErr("");
    setBusy(true);
    try {
      const result = await api<{ devOtp?: string }>("auth/request-otp", { body: { phone } });
      setDevOtp(result.devOtp ?? null);
      setStep("otp");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function register() {
    setErr("");
    setBusy(true);
    try {
      const result = await api<{ token: string; user: User }>("auth/verify-otp", {
        body: { phone, otp, name: name.trim(), role, mode: "register" },
      });
      login(result.token, result.user);
      if (role === "SHOPKEEPER") router.replace("/shop/register");
      else if (role === "DELIVERY_PARTNER") router.replace("/driver/register");
      else router.replace(safeInternalPath(sp.get("next"), window.location.origin) ?? "/");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">Create your account</h1>
        <p className="mt-1 text-sm text-slate-600">Register with your mobile number and verify it with a one-time code.</p>
      </div>
      {step === "details" ? (
        <Card className="space-y-4">
          <Field label="Account type">
            <Select value={role} onChange={(e) => setRole(e.target.value as RegistrationRole)}>
              <option value="CUSTOMER">Customer</option>
              <option value="SHOPKEEPER">Shopkeeper</option>
              <option value="DELIVERY_PARTNER">Delivery partner</option>
            </Select>
          </Field>
          <Field label="Full name">
            <Input autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" />
          </Field>
          <Field label="Mobile number" hint="We will send a 6-digit OTP">
            <Input autoComplete="tel-national" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} placeholder="98XXXXXXXX" />
          </Field>
          {role !== "CUSTOMER" && <Alert kind="info">After verifying your number, you’ll complete your {role === "SHOPKEEPER" ? "shop" : "delivery partner"} profile for admin review.</Alert>}
          {err && <Alert>{err}</Alert>}
          <Btn size="lg" className="w-full" loading={busy} disabled={name.trim().length < 2 || phone.length !== 10} onClick={sendOtp}>Continue with OTP</Btn>
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="text-sm text-slate-600">
            Verify +91 {phone}.{" "}
            <button className="font-semibold text-emerald-700 underline" onClick={() => setStep("details")}>Change details</button>
          </div>
          {devOtp && <Alert kind="warn">Development mode: SMS is not connected. Your OTP is <b>{devOtp}</b> <button className="ml-1 font-semibold underline" onClick={() => setOtp(devOtp)}>Fill</button></Alert>}
          <Field label="6-digit OTP">
            <Input autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
          </Field>
          {err && <Alert>{err}</Alert>}
          <Btn size="lg" className="w-full" loading={busy} disabled={otp.length !== 6} onClick={register}>Create account</Btn>
        </Card>
      )}
      <p className="text-center text-sm text-slate-600">
        Already registered?{" "}
        <Link className="font-semibold text-emerald-700 underline" href={loginHref}>Log in</Link>
      </p>
    </div>
  );
}

export default function RegisterPage() {
  return <Suspense><RegistrationForm /></Suspense>;
}
