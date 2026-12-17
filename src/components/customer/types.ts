export type CartData = {
  empty: boolean; cartId: string;
  shop: { id: string; name: string; onlinePayments: boolean; minOrderAmount: string };
  items: { productId: string; name: string; unit: string; price: string; mrp: string; qty: number; stock: number; unavailable: boolean; image: string | null }[];
  distanceKm: number | null; deliveryFeeKnown: boolean; commission: { pct: number };
  amounts: { mrpTotal: string; discountTotal: string; subtotal: string; taxAmount: string; deliveryFee: string; total: string };
  problems: string[]; canCheckout: boolean;
};
export type Address = { id: string; label: string; line1: string; landmark: string | null; village: string | null; city: string | null; pincode: string | null; isDefault: boolean; contactPhone: string | null };
