"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ProductList, ShopList } from "@/components/customer/HomeFeed";

function Results() {
  const q = useSearchParams().get("q") ?? "";
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Results for “{q}”</h1>
      <h2 className="font-bold">Shops</h2><ShopList q={q} />
      <h2 className="font-bold">Products</h2><ProductList query={`q=${encodeURIComponent(q)}`} />
    </div>
  );
}
export default function SearchPage() { return <Suspense><Results /></Suspense>; }
