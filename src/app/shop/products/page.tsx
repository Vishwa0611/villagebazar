"use client";
import { useState } from "react";
import { api, uploadFile, useApi } from "@/lib/client";
import { useShop } from "@/components/shop/useShop";
import { Alert, Btn, Card, Empty, Field, Input, Loading, Select, Textarea, money } from "@/components/ui";

type P = { id: string; name: string; description: string | null; unit: string; mrp: string; price: string; isAvailable: boolean; quantity: number; lowStockThreshold: number; categoryId: string | null; images: string[] };
const blank = { name: "", description: "", unit: "1 pc", mrp: "", price: "", quantity: "0", lowStockThreshold: "5", categoryId: "", isAvailable: true, images: [] as string[] };

export default function ShopProducts() {
  const me = useShop();
  const { data, loading, reload } = useApi<{ products: P[] }>(me.data ? "shop/products" : null);
  const cats = useApi<{ categories: { id: string; name: string }[] }>("categories");
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const [f, setF] = useState(blank);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  function open(p?: P) {
    setErr("");
    setF(p ? { name: p.name, description: p.description ?? "", unit: p.unit, mrp: p.mrp, price: p.price, quantity: String(p.quantity), lowStockThreshold: String(p.lowStockThreshold), categoryId: p.categoryId ?? "", isAvailable: p.isAvailable, images: p.images } : blank);
    setEdit(p?.id ?? "new");
  }
  async function save() {
    setBusy(true); setErr("");
    try {
      const body = { name: f.name, description: f.description || undefined, unit: f.unit, mrp: Number(f.mrp), price: Number(f.price), quantity: Number(f.quantity), lowStockThreshold: Number(f.lowStockThreshold), categoryId: f.categoryId || undefined, isAvailable: f.isAvailable, images: f.images };
      if (edit === "new") await api("shop/products", { body }); else await api(`shop/products/${edit}`, { method: "PATCH", body });
      setEdit(null); await reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  if (loading || me.loading) return <Loading />;
  const list = (data?.products ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-extrabold">Products & inventory</h1><Btn onClick={() => open()}>+ Add product</Btn></div>
      <Input placeholder="Search your products…" value={q} onChange={(e) => setQ(e.target.value)} />
      {edit && (
        <Card className="space-y-3 border-emerald-400">
          <h2 className="font-bold">{edit === "new" ? "Add product" : "Edit product"}</h2>
          <Field label="Product name"><Input value={f.name} onChange={set("name")} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Unit / size"><Input value={f.unit} onChange={set("unit")} placeholder="1 kg, 500 ml…" /></Field>
            <Field label="MRP (₹)"><Input type="number" inputMode="decimal" min="0" value={f.mrp} onChange={set("mrp")} /></Field>
            <Field label="Selling price (₹)" hint={Number(f.mrp) > Number(f.price) && f.price ? `${Math.round(((Number(f.mrp) - Number(f.price)) / Number(f.mrp)) * 100)}% discount` : "Set lower than MRP for a discount"}><Input type="number" inputMode="decimal" min="0" value={f.price} onChange={set("price")} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Stock quantity"><Input type="number" min="0" value={f.quantity} onChange={set("quantity")} /></Field>
            <Field label="Low-stock alert at"><Input type="number" min="0" value={f.lowStockThreshold} onChange={set("lowStockThreshold")} /></Field>
            <Field label="Category"><Select value={f.categoryId} onChange={set("categoryId")}><option value="">Same as shop</option>{cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          </div>
          <Field label="Description"><Textarea rows={2} value={f.description} onChange={set("description")} /></Field>
          <div>
            <div className="mb-1 text-sm font-medium">Photos (max 5)</div>
            <div className="flex flex-wrap items-center gap-2">
              {f.images.map((u) => <div key={u} className="relative">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={u} alt="" className="h-16 w-16 rounded-lg border object-cover" /><button className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs text-white" onClick={() => setF({ ...f, images: f.images.filter((x) => x !== u) })}>×</button></div>)}
              {f.images.length < 5 && <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { try { const url = await uploadFile(file); setF((p) => ({ ...p, images: [...p.images, url] })); } catch (x) { setErr((x as Error).message); } e.target.value = ""; } }} />}
            </div>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.isAvailable} onChange={(e) => setF({ ...f, isAvailable: e.target.checked })} /> Available for sale</label>
          {err && <Alert>{err}</Alert>}
          <div className="flex gap-2"><Btn loading={busy} disabled={!f.name || !f.mrp || !f.price} onClick={save}>Save product</Btn><Btn variant="ghost" onClick={() => setEdit(null)}>Cancel</Btn></div>
        </Card>
      )}
      {!list.length && !edit && <Empty icon="🛍️">No products yet. Add your first product.</Empty>}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((p) => (
          <Card key={p.id} className="flex gap-3 !p-3">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-2xl">{/* eslint-disable-next-line @next/next/no-img-element */}{p.images[0] ? <img src={p.images[0]} alt="" className="h-full w-full rounded-xl object-cover" /> : "🛒"}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{p.name} <span className="text-xs font-normal text-slate-500">{p.unit}</span></div>
              <div className="text-sm"><b>{money(p.price)}</b> {Number(p.mrp) > Number(p.price) && <span className="text-xs text-slate-400 line-through">{money(p.mrp)}</span>}</div>
              <div className={`text-xs font-semibold ${p.quantity === 0 ? "text-red-600" : p.quantity <= p.lowStockThreshold ? "text-amber-600" : "text-slate-600"}`}>Stock: {p.quantity}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                <Btn size="sm" variant="secondary" onClick={() => open(p)}>Edit</Btn>
                <Btn size="sm" variant="ghost" onClick={async () => { await api(`shop/products/${p.id}`, { method: "PATCH", body: { isAvailable: !p.isAvailable } }); await reload(); }}>{p.isAvailable ? "Mark unavailable" : "Mark available"}</Btn>
                <Btn size="sm" variant="ghost" onClick={async () => { if (confirm(`Delete ${p.name}?`)) { await api(`shop/products/${p.id}`, { method: "DELETE" }); await reload(); } }}>Delete</Btn>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
