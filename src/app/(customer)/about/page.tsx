import type { Metadata } from "next";

export const metadata: Metadata = { title: "About us", description: "Village Kart connects villages and small towns with their trusted local shops." };

export default function About() {
  return (
    <article className="prose mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-extrabold">About Village Kart</h1>
      <p>Village Kart is a hyperlocal marketplace for villages, small towns and semi-urban areas of India. We help the shops you already trust — kirana stores, vegetable sellers, dairies, mobile and electronics shops — reach you at home.</p>
      <p>Customers order in Hindi or English, pay by UPI or Cash on Delivery, and a nearby delivery partner brings the order. Shopkeepers receive their sales share directly through our payment partner; delivery partners earn for every delivery.</p>
      <h2 className="text-lg font-bold">Why local?</h2>
      <p>Money stays in your community, deliveries are quick because shops are close by, and every order is handed over with a delivery OTP for safety.</p>
    </article>
  );
}
