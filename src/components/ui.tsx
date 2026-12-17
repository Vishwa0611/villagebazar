"use client";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { inr } from "@/lib/money";

export const money = inr;

export function Btn({ variant = "primary", size = "md", loading, className = "", children, disabled, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" | "dark"; size?: "sm" | "md" | "lg"; loading?: boolean }) {
  const v = {
    primary: "bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-300",
    secondary: "bg-white text-emerald-700 border border-emerald-600 hover:bg-emerald-50 disabled:opacity-50",
    danger: "bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300",
    ghost: "bg-transparent text-slate-700 hover:bg-slate-100 disabled:opacity-50",
    dark: "bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-50",
  }[variant];
  const s = { sm: "px-3 py-1.5 text-sm min-h-9", md: "px-4 py-2.5 text-base min-h-11", lg: "px-5 py-3.5 text-lg min-h-14" }[size];
  return (
    <button {...p} disabled={disabled || loading} className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors ${v} ${s} ${className}`}>
      {loading && <Spinner small />}{children}
    </button>
  );
}

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) =>
  <div className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</div>;

export const Spinner = ({ small }: { small?: boolean }) =>
  <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? "h-4 w-4" : "h-7 w-7 text-emerald-600"}`} role="status" aria-label="Loading" />;

export const Loading = () => <div className="flex justify-center p-10"><Spinner /></div>;

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info" | "warn"; children: ReactNode }) {
  const c = { error: "bg-red-50 text-red-800 border-red-200", success: "bg-emerald-50 text-emerald-800 border-emerald-200", info: "bg-sky-50 text-sky-800 border-sky-200", warn: "bg-amber-50 text-amber-900 border-amber-200" }[kind];
  return <div role="alert" className={`rounded-xl border px-4 py-3 text-sm ${c}`}>{children}</div>;
}

const BADGE: Record<string, string> = {
  NEW: "bg-sky-100 text-sky-800", ACCEPTED: "bg-indigo-100 text-indigo-800", PREPARING: "bg-amber-100 text-amber-800", READY_FOR_PICKUP: "bg-orange-100 text-orange-800",
  PICKED_UP: "bg-violet-100 text-violet-800", DELIVERED: "bg-emerald-100 text-emerald-800", CANCELLED: "bg-red-100 text-red-800", PENDING_PAYMENT: "bg-yellow-100 text-yellow-800",
  PAID: "bg-emerald-100 text-emerald-800", PENDING: "bg-yellow-100 text-yellow-800", FAILED: "bg-red-100 text-red-800", REFUNDED: "bg-slate-200 text-slate-800", REFUND_PENDING: "bg-orange-100 text-orange-800",
  COD_PENDING: "bg-slate-100 text-slate-700", COD_COLLECTED: "bg-emerald-100 text-emerald-800", APPROVED: "bg-emerald-100 text-emerald-800", ACTIVE: "bg-emerald-100 text-emerald-800",
  VERIFIED: "bg-emerald-100 text-emerald-800", REJECTED: "bg-red-100 text-red-800", SUSPENDED: "bg-red-100 text-red-800", NOT_SUBMITTED: "bg-slate-100 text-slate-700",
  VERIFICATION_PENDING: "bg-yellow-100 text-yellow-800", KYC_PENDING: "bg-yellow-100 text-yellow-800", OPEN: "bg-yellow-100 text-yellow-800", RESOLVED: "bg-emerald-100 text-emerald-800",
  COMPLETED: "bg-emerald-100 text-emerald-800", REQUESTED: "bg-yellow-100 text-yellow-800", PROCESSED: "bg-emerald-100 text-emerald-800", DISPUTED: "bg-red-100 text-red-800",
  HANDED_OVER: "bg-emerald-100 text-emerald-800", WAIVED: "bg-slate-200 text-slate-800",
};
export const Badge = ({ s }: { s: string }) =>
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${BADGE[s] ?? "bg-slate-100 text-slate-700"}`}>{s.replace(/_/g, " ")}</span>;

const inputCls = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-200";
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>;
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={`${inputCls} ${p.className ?? ""}`} />;

export const Empty = ({ icon = "📭", children }: { icon?: string; children: ReactNode }) =>
  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500"><div className="mb-2 text-4xl">{icon}</div>{children}</div>;

export const Stat = ({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: "warn" | "good" }) =>
  <Card className={tone === "warn" ? "border-amber-300 bg-amber-50" : tone === "good" ? "border-emerald-200 bg-emerald-50" : ""}>
    <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
    <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}
  </Card>;

export const Table = ({ head, children }: { head: string[]; children: ReactNode }) =>
  <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
    <table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100 [&_td]:px-3 [&_td]:py-2.5">{children}</tbody></table>
  </div>;

export const fmtDate = (d: string | Date | null | undefined) => d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "–";

/** Shows the QR + UPI link for a payment, and the sandbox simulator buttons. */
export function PaymentPanel({ payment, onSimulate, busy }: {
  payment: { id: string; status: string; amount: string; qrImage: string | null; upiIntent: string | null; simulator: boolean; failureReason: string | null };
  onSimulate: (o: "SUCCESS" | "FAILED" | "SUCCESS_TWICE") => void; busy?: boolean;
}) {
  return (
    <Card className="text-center">
      <div className="text-sm text-slate-500">Scan with Google Pay, PhonePe, Paytm or any UPI app</div>
      <div className="my-1 text-3xl font-bold">{money(payment.amount)}</div>
      {payment.qrImage
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={payment.qrImage} alt="UPI QR code" className="mx-auto h-56 w-56 rounded-xl border" />
        : <Alert kind="warn">QR is not available. Use the pay button below.</Alert>}
      {payment.upiIntent && <a href={payment.upiIntent} className="mt-3 block rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white sm:hidden">Pay with UPI app</a>}
      <div className="mt-3 flex items-center justify-center gap-2 text-sm"><Spinner small /> Waiting for payment confirmation from the bank…</div>
      <p className="mt-1 text-xs text-slate-500">Your order is confirmed only after the payment gateway verifies the payment. Do not pay twice.</p>
      {payment.simulator && (
        <div className="mt-4 rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-left">
          <div className="text-xs font-semibold text-amber-900">SANDBOX SIMULATOR – no real money. Sends a signed test webhook to the server.</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn size="sm" disabled={busy} onClick={() => onSimulate("SUCCESS")}>Simulate success</Btn>
            <Btn size="sm" variant="danger" disabled={busy} onClick={() => onSimulate("FAILED")}>Simulate failure</Btn>
            <Btn size="sm" variant="secondary" disabled={busy} onClick={() => onSimulate("SUCCESS_TWICE")}>Duplicate webhook test</Btn>
          </div>
        </div>
      )}
    </Card>
  );
}
