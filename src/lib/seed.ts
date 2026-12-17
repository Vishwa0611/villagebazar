/**
 * Idempotent bootstrap: default categories always; demo marketplace data only when SEED_DEMO_DATA=true.
 * Runs once per server process, guarded by a Postgres advisory lock.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  categories, deliveryPartners, driverWallets, inventory, productImages, products, shopkeepers, shopPaymentAccounts, shops, users, vendors,
  addresses, customerProfiles,
} from "@/db/schema";
import { encryptField } from "@/lib/auth";
import { DEFAULT_LOC } from "@/lib/catalog";

const CATS = [
  ["Grocery", "किराना", "grocery", "🌾"], ["Vegetables & Fruits", "सब्ज़ी और फल", "vegetables-fruits", "🥬"], ["Dairy", "डेयरी", "dairy", "🥛"],
  ["Snacks & Beverages", "नमकीन और पेय", "snacks-beverages", "🍪"], ["Electronics", "इलेक्ट्रॉनिक्स", "electronics", "🔌"],
  ["Mobile Accessories", "मोबाइल एक्सेसरीज़", "mobile-accessories", "📱"], ["Clothing", "कपड़े", "clothing", "👕"],
  ["Household", "घरेलू सामान", "household", "🧹"], ["Stationery", "स्टेशनरी", "stationery", "✏️"], ["Medical (licence required)", "दवाइयाँ", "medical", "💊"],
  ["Other Local Products", "अन्य", "other", "🛍️"],
] as const;

let done: Promise<void> | null = null;
export function ensureSeeded() {
  done ??= run().catch((e) => { done = null; throw e; });
  return done;
}

async function run() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
    for (let i = 0; i < CATS.length; i++) {
      const [name, nameHi, slug, icon] = CATS[i];
      await tx.insert(categories).values({ name, nameHi, slug, icon, sortOrder: i }).onConflictDoNothing();
    }
    const configuredAdminPhone = process.env.ADMIN_PHONE?.trim();
    if (configuredAdminPhone) {
      if (!/^[6-9]\d{9}$/.test(configuredAdminPhone)) throw new Error("ADMIN_PHONE must be a valid 10-digit Indian mobile number");
      const [configuredAdmin] = await tx.select().from(users).where(eq(users.phone, configuredAdminPhone));
      if (!configuredAdmin) {
        await tx.insert(users).values({ phone: configuredAdminPhone, name: "Platform Admin", role: "SUPER_ADMIN" });
      } else if (configuredAdmin.role !== "ADMIN" && configuredAdmin.role !== "SUPER_ADMIN") {
        throw new Error("ADMIN_PHONE already belongs to a non-admin account; refusing to change its role");
      }
    }
    if (process.env.SEED_DEMO_DATA !== "true") return;
    const mkUser = async (phone: string, name: string, role: typeof users.$inferInsert.role) =>
      (await tx.insert(users).values({ phone, name, role }).onConflictDoNothing().returning())[0] ?? (await tx.select().from(users).where(eq(users.phone, phone)))[0];

    const adminPhone = process.env.ADMIN_PHONE || "9000000001";
    const admin = await mkUser(adminPhone, "Platform Admin", "SUPER_ADMIN");
    if (admin.role !== "ADMIN" && admin.role !== "SUPER_ADMIN") throw new Error("Demo ADMIN_PHONE already belongs to a non-admin account");
    const [exists] = await tx.select().from(users).where(eq(users.phone, "9000000010"));
    if (exists) return;
    const cat = Object.fromEntries((await tx.select().from(categories)).map((c) => [c.slug, c.id]));
    const C = DEFAULT_LOC;

    const cust = await mkUser("9000000010", "Demo Customer", "CUSTOMER");
    await tx.insert(customerProfiles).values({ userId: cust.id }).onConflictDoNothing();
    await tx.insert(addresses).values({ userId: cust.id, label: "Home", line1: "House 12, Near Shiv Mandir", landmark: "Shiv Mandir", village: "Rampur", city: "Sitapur", pincode: "261001", lat: C.lat + 0.012, lng: C.lng + 0.01, contactPhone: "9000000010", isDefault: true });

    type P = [string, string, number, number, number, string?];
    const shopDefs: { phone: string; owner: string; name: string; cat: string; dlat: number; dlng: number; village: string; status: "APPROVED" | "PENDING"; vendor: "ACTIVE" | "NONE"; featured?: boolean; items: P[] }[] = [
      { phone: "9000000021", owner: "Ramesh Sharma", name: "Sharma Kirana Store", cat: "grocery", dlat: 0.004, dlng: 0.003, village: "Rampur", status: "APPROVED", vendor: "ACTIVE", featured: true, items: [
        ["Wheat Flour (Atta)", "5 kg", 260, 235, 40, "grocery"], ["Toor Dal", "1 kg", 170, 155, 50, "grocery"], ["Sugar", "1 kg", 52, 48, 80, "grocery"],
        ["Mustard Oil", "1 L", 165, 150, 30, "grocery"], ["Iodised Salt", "1 kg", 28, 25, 100, "grocery"], ["Basmati Rice", "5 kg", 520, 465, 25, "grocery"],
        ["Instant Noodles (4 pack)", "4 × 70 g", 56, 52, 60, "snacks-beverages"], ["Glucose Biscuits", "250 g", 25, 25, 90, "snacks-beverages"], ["Tea Leaves", "250 g", 120, 105, 3, "grocery"], ["Laundry Soap", "1 pc", 20, 20, 70, "household"],
      ] },
      { phone: "9000000022", owner: "Sunita Devi", name: "Gupta Fresh Sabzi Mandi", cat: "vegetables-fruits", dlat: -0.006, dlng: 0.004, village: "Rampur", status: "APPROVED", vendor: "ACTIVE", featured: true, items: [
        ["Potato", "1 kg", 30, 28, 100, "vegetables-fruits"], ["Onion", "1 kg", 40, 35, 100, "vegetables-fruits"], ["Tomato", "1 kg", 50, 40, 60, "vegetables-fruits"],
        ["Banana", "1 dozen", 60, 55, 40, "vegetables-fruits"], ["Apple", "1 kg", 180, 160, 30, "vegetables-fruits"], ["Fresh Coriander", "100 g", 10, 10, 50, "vegetables-fruits"],
      ] },
      { phone: "9000000023", owner: "Raju Verma", name: "Raju Mobile & Electronics", cat: "electronics", dlat: 0.009, dlng: -0.006, village: "Bhawanipur", status: "APPROVED", vendor: "ACTIVE", items: [
        ["Mobile Charger 20W", "1 pc", 499, 349, 20, "mobile-accessories"], ["USB Cable (Type-C)", "1 m", 199, 129, 40, "mobile-accessories"], ["Wired Earphones", "1 pc", 299, 199, 30, "mobile-accessories"],
        ["Power Bank 10000 mAh", "1 pc", 1299, 999, 10, "electronics"], ["LED Bulb 9W", "1 pc", 120, 99, 50, "electronics"], ["Tempered Glass", "1 pc", 150, 99, 35, "mobile-accessories"],
      ] },
      { phone: "9000000024", owner: "Mohan Yadav", name: "Shree Dairy & Sweets", cat: "dairy", dlat: -0.003, dlng: -0.008, village: "Bhawanipur", status: "APPROVED", vendor: "NONE", items: [
        ["Full Cream Milk", "1 L", 66, 64, 50, "dairy"], ["Fresh Paneer", "200 g", 90, 85, 20, "dairy"], ["Curd (Dahi)", "400 g", 40, 38, 30, "dairy"], ["Pure Ghee", "500 ml", 320, 295, 15, "dairy"],
      ] },
      { phone: "9000000025", owner: "Anita Singh", name: "New Style Garments", cat: "clothing", dlat: 0.02, dlng: 0.02, village: "Rampur", status: "PENDING", vendor: "NONE", items: [] },
    ];
    for (const d of shopDefs) {
      const u = await mkUser(d.phone, d.owner, "SHOPKEEPER");
      const [sk] = await tx.insert(shopkeepers).values({ userId: u.id, ownerName: d.owner }).returning();
      const [shop] = await tx.insert(shops).values({
        shopkeeperId: sk.id, categoryId: cat[d.cat], name: d.name, phone: d.phone, address: `Main Market, ${d.village}`, village: d.village, city: "Sitapur", pincode: "261001",
        lat: C.lat + d.dlat, lng: C.lng + d.dlng, status: d.status, featured: !!d.featured, orderCount: d.featured ? 25 : 5,
        rating: d.status === "APPROVED" ? "4.40" : "0", ratingCount: d.status === "APPROVED" ? 18 : 0, opensAt: "00:00", closesAt: "23:59", minOrderAmount: "50",
        description: "Trusted local shop. Fresh stock, fair prices.",
      }).returning();
      if (d.vendor === "ACTIVE") {
        await tx.insert(shopPaymentAccounts).values({
          shopId: shop.id, legalName: d.owner, mobile: d.phone, upiId: `${d.phone}@upi`, accountHolder: d.owner, bankAccountEnc: encryptField("000000000000"), bankAccountLast4: "0000",
          ifsc: "SBIN0000001", upiVerified: true, bankVerified: true, kycStatus: "VERIFIED", beneficiaryName: d.owner,
        });
        await tx.insert(vendors).values({ shopId: shop.id, provider: "SIMULATOR", providerVendorId: `shop_${shop.id.replace(/-/g, "").slice(0, 24)}`, status: "ACTIVE", activatedAt: new Date(), requirements: [] });
      }
      for (const [name, unit, mrp, price, qty, c] of d.items) {
        const [p] = await tx.insert(products).values({ shopId: shop.id, categoryId: cat[c ?? d.cat], name, unit, mrp: String(mrp), price: String(price), sponsored: name === "Mobile Charger 20W" }).returning();
        await tx.insert(inventory).values({ productId: p.id, quantity: qty, lowStockThreshold: 5 });
      }
    }
    const drivers: [string, string, string, number, number, boolean, string][] = [
      ["9000000031", "Vikram Singh", "Motorcycle", 0.005, 0.002, true, "0"],
      ["9000000032", "Deepak Kumar", "Bicycle", -0.004, 0.003, true, "40"], // has unpaid dues → blocked (demo)
      ["9000000033", "Imran Khan", "Motorcycle", 0.01, 0.01, false, "0"],
    ];
    for (const [phone, name, vehicle, dlat, dlng, approved, dues] of drivers) {
      const u = await mkUser(phone, name, "DELIVERY_PARTNER");
      const [dp] = await tx.insert(deliveryPartners).values({
        userId: u.id, fullName: name, vehicleType: vehicle, vehicleNumber: vehicle === "Bicycle" ? null : "UP34 AB 1234", address: "Rampur", status: approved ? "APPROVED" : "PENDING",
        lat: C.lat + dlat, lng: C.lng + dlng,
      }).returning();
      await tx.insert(driverWallets).values({ partnerId: dp.id, outstandingDues: dues });
    }
    void productImages;
  });
}
