"use client";
import { useApi } from "@/lib/client";
import { Empty, Loading, Table, fmtDate, money } from "@/components/ui";

export default function DriverHistory() {
  const { data, loading } = useApi<{ deliveries: { id: string; orderNo: string; shopName: string; deliveredAt: string; earning: string; method: string; cash: string }[] }>("driver/history");
  if (loading) return <Loading />;
  if (!data?.deliveries.length) return <Empty icon="🧾">No completed deliveries yet.</Empty>;
  return (
    <div className="space-y-3"><h1 className="text-xl font-extrabold">Delivery history</h1>
      <Table head={["Order", "Shop", "Delivered", "Payment", "Earning"]}>{data.deliveries.map((d) => <tr key={d.id}><td>#{d.orderNo}</td><td>{d.shopName}</td><td>{fmtDate(d.deliveredAt)}</td><td>{d.method === "COD" ? `Cash ${money(d.cash)}` : "Online"}</td><td className="font-bold text-emerald-700">{money(d.earning)}</td></tr>)}</Table></div>
  );
}
