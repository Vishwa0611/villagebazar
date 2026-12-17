"use client";
import { useState } from "react";
import { useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { ShopList } from "@/components/customer/HomeFeed";

export default function ShopsPage() {
  const { t } = useApp();
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("distance");
  const cats = useApi<{ categories: { id: string; name: string; slug: string; icon: string }[] }>("categories");
  return (
    <div>
      <h1 className="text-2xl font-extrabold">{t("Nearby shops")}</h1>
      <div className="my-3 flex gap-2 overflow-x-auto pb-1">
        <button onClick={() => setCategory("")} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${!category ? "border-emerald-600 bg-emerald-600 text-white" : "bg-white"}`}>All</button>
        {cats.data?.categories.map((c) => <button key={c.id} onClick={() => setCategory(c.slug)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${category === c.slug ? "border-emerald-600 bg-emerald-600 text-white" : "bg-white"}`}>{c.icon} {c.name}</button>)}
      </div>
      <div className="mb-3 flex items-center gap-2 text-sm"><span>{t("Sort")}:</span>
        {[["distance", t("Distance")], ["popularity", t("Popularity")], ["rating", t("Rating")]].map(([v, l]) => <button key={v} onClick={() => setSort(v)} className={`rounded-lg px-2.5 py-1 font-semibold ${sort === v ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{l}</button>)}
      </div>
      <ShopList category={category} sort={sort} />
    </div>
  );
}
