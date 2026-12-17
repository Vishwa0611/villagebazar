import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy" };

export default function Privacy() {
  return (
    <article className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-extrabold">Privacy policy</h1>
      <p className="text-sm text-slate-500">Template text – have it reviewed by a lawyer before launch (DPDP Act 2023).</p>
      <h2 className="font-bold">What we collect</h2>
      <p>Mobile number, name, delivery addresses and location (only when you allow it), order history, and – for shopkeepers and delivery partners – KYC documents and bank/UPI details.</p>
      <h2 className="font-bold">How we use it</h2>
      <p>To process orders and payments, assign deliveries, prevent fraud, send order notifications and provide support. We do not sell your personal data.</p>
      <h2 className="font-bold">Payments</h2>
      <p>Online payments are processed by our licensed payment gateway. We never see or store your UPI PIN, card or bank login details. Shopkeeper bank account numbers are stored encrypted.</p>
      <h2 className="font-bold">Your rights</h2>
      <p>You can view or correct your details in your profile and ask us to delete your account through the Contact page. Financial records must be retained as required by law.</p>
    </article>
  );
}
