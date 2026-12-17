import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms & conditions" };

export default function Terms() {
  return (
    <article className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-extrabold">Terms &amp; conditions</h1>
      <p className="text-sm text-slate-500">Template text – have it reviewed by a lawyer before launch.</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Village Kart is a marketplace. Products are sold by independent local shops; each order contains products from one shop.</li>
        <li>Prices, stock and availability are set by the shop. Delivery fees depend on distance and are shown before you pay.</li>
        <li>Online orders are confirmed only after the payment gateway verifies the payment. Unpaid online orders are cancelled automatically after 30 minutes.</li>
        <li>Cash on Delivery: pay the full amount shown to the delivery partner. Share the delivery OTP only after receiving your order.</li>
        <li>Orders can be cancelled before the shop accepts them. Paid orders that are cancelled are refunded to the original payment method.</li>
        <li>Medicines and other regulated products are sold only by licensed shops and subject to applicable law.</li>
        <li>We may suspend accounts that misuse the platform.</li>
      </ol>
    </article>
  );
}
