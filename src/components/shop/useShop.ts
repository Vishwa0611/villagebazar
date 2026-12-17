"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApi } from "@/lib/client";

export type ShopMe = {
  shop: { id: string; name: string; status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED"; rejectReason: string | null; isOpen: boolean; opensAt: string; closesAt: string; description: string | null; minOrderAmount: string; deliveryRadiusKm: number; phone: string; address: string; photoUrl: string | null; lat: number; lng: number };
  category: { name: string } | null;
  documents: { id: string; type: string; status: string; fileUrl: string }[];
  paymentAccount: { legalName: string; mobile: string; upiId: string | null; accountHolder: string; bankLast4: string; ifsc: string; upiVerified: boolean; bankVerified: boolean; kycStatus: string } | null;
  vendor: { status: string; provider: string | null; rejectionReason: string | null; requirements: string[] };
};

/** Loads the shopkeeper's shop; redirects to registration if none exists yet. */
export function useShop() {
  const router = useRouter();
  const r = useApi<ShopMe & { code?: string }>("shop/me");
  useEffect(() => { if (r.error && /register your shop/i.test(r.error)) router.replace("/shop/register"); }, [r.error, router]);
  return r;
}
