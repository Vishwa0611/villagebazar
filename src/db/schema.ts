/**
 * Village Kart – database schema (PostgreSQL / Drizzle).
 * - Money columns are NUMERIC(12,2). Never floats.
 * - All timestamps are timestamptz (stored in UTC).
 * - Financial tables (payments, platform_transactions, driver_transactions, ...) are append-only by convention:
 *   corrections are posted as new (reversal) rows, never UPDATE/DELETE of history.
 */
import {
  pgTable, uuid, text, numeric, integer, boolean, timestamp, jsonb, doublePrecision,
  index, uniqueIndex,
} from "drizzle-orm/pg-core";

const pk = () => uuid("id").primaryKey().defaultRandom();
const created = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const money = (name: string) => numeric(name, { precision: 12, scale: 2 }).notNull().default("0");
const fkUuid = (name: string) => uuid(name);

export type Role = "CUSTOMER" | "SHOPKEEPER" | "DELIVERY_PARTNER" | "ADMIN" | "SUPER_ADMIN";
export type VendorStatus =
  | "NOT_SUBMITTED" | "VERIFICATION_PENDING" | "KYC_PENDING" | "VERIFIED" | "REJECTED" | "ACTIVE" | "SUSPENDED";
export type OrderStatus =
  | "PENDING_PAYMENT" | "NEW" | "ACCEPTED" | "PREPARING" | "READY_FOR_PICKUP" | "PICKED_UP" | "DELIVERED" | "CANCELLED";

// ───────────────────────── Identity ─────────────────────────
export const users = pgTable("users", {
  id: pk(),
  phone: text("phone").notNull(),
  name: text("name"),
  role: text("role").$type<Role>().notNull().default("CUSTOMER"),
  status: text("status").$type<"ACTIVE" | "SUSPENDED">().notNull().default("ACTIVE"),
  language: text("language").notNull().default("en"),
  avatarUrl: text("avatar_url"),
  fcmToken: text("fcm_token"),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("users_phone_uq").on(t.phone), index("users_role_idx").on(t.role)]);

export const otpCodes = pgTable("otp_codes", {
  id: pk(),
  phone: text("phone").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("otp_phone_idx").on(t.phone, t.createdAt)]);

export const customerProfiles = pgTable("customer_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id),
  email: text("email"),
  defaultAddressId: uuid("default_address_id"),
  createdAt: created(),
});

export const addresses = pgTable("addresses", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  label: text("label").notNull().default("Home"),
  line1: text("line1").notNull(),
  landmark: text("landmark"),
  village: text("village"),
  city: text("city"),
  pincode: text("pincode"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  contactPhone: text("contact_phone"),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: created(),
}, (t) => [index("addresses_user_idx").on(t.userId)]);

// ───────────────────────── Catalog ─────────────────────────
export const categories = pgTable("categories", {
  id: pk(),
  name: text("name").notNull(),
  nameHi: text("name_hi"),
  slug: text("slug").notNull(),
  icon: text("icon").notNull().default("🛒"),
  commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => [uniqueIndex("categories_slug_uq").on(t.slug)]);

export const shopkeepers = pgTable("shopkeepers", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  ownerName: text("owner_name").notNull(),
  email: text("email"),
  businessDetails: text("business_details"),
  gstin: text("gstin"),
  createdAt: created(),
}, (t) => [uniqueIndex("shopkeepers_user_uq").on(t.userId)]);

export const shops = pgTable("shops", {
  id: pk(),
  shopkeeperId: uuid("shopkeeper_id").notNull().references(() => shopkeepers.id),
  categoryId: uuid("category_id").references(() => categories.id),
  name: text("name").notNull(),
  description: text("description"),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  village: text("village"),
  city: text("city"),
  pincode: text("pincode"),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  status: text("status").$type<"PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED">().notNull().default("PENDING"),
  rejectReason: text("reject_reason"),
  isOpen: boolean("is_open").notNull().default(true),
  opensAt: text("opens_at").notNull().default("08:00"),
  closesAt: text("closes_at").notNull().default("21:00"),
  deliveryRadiusKm: doublePrecision("delivery_radius_km").notNull().default(8),
  minOrderAmount: money("min_order_amount"),
  photoUrl: text("photo_url"),
  rating: numeric("rating", { precision: 3, scale: 2 }).notNull().default("0"),
  ratingCount: integer("rating_count").notNull().default(0),
  orderCount: integer("order_count").notNull().default(0),
  featured: boolean("featured").notNull().default(false),
  promotedUntil: timestamp("promoted_until", { withTimezone: true }),
  commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }),
  promoCommissionPct: numeric("promo_commission_pct", { precision: 5, scale: 2 }),
  promoCommissionUntil: timestamp("promo_commission_until", { withTimezone: true }),
  subscriptionPlan: text("subscription_plan"),
  subscriptionFee: money("subscription_fee"),
  subscriptionPaidUntil: timestamp("subscription_paid_until", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("shops_status_idx").on(t.status), index("shops_geo_idx").on(t.lat, t.lng), index("shops_shopkeeper_idx").on(t.shopkeeperId)]);

export const shopDocuments = pgTable("shop_documents", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  type: text("type").notNull(),
  fileUrl: text("file_url").notNull(),
  status: text("status").notNull().default("PENDING"),
  note: text("note"),
  createdAt: created(),
}, (t) => [index("shop_docs_shop_idx").on(t.shopId)]);

export const shopPaymentAccounts = pgTable("shop_payment_accounts", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  legalName: text("legal_name").notNull(),
  mobile: text("mobile").notNull(),
  email: text("email"),
  upiId: text("upi_id"),
  accountHolder: text("account_holder").notNull(),
  bankAccountEnc: text("bank_account_enc").notNull(), // AES-256-GCM encrypted
  bankAccountLast4: text("bank_account_last4").notNull(),
  ifsc: text("ifsc").notNull(),
  pan: text("pan"),
  upiVerified: boolean("upi_verified").notNull().default(false),
  bankVerified: boolean("bank_verified").notNull().default(false),
  beneficiaryName: text("beneficiary_name"),
  kycStatus: text("kyc_status").notNull().default("PENDING"),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("spa_shop_uq").on(t.shopId)]);

export const vendors = pgTable("vendors", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  provider: text("provider").notNull(), // CASHFREE | SIMULATOR
  providerVendorId: text("provider_vendor_id").notNull(),
  status: text("status").$type<VendorStatus>().notNull().default("NOT_SUBMITTED"),
  requirements: jsonb("requirements").$type<string[]>().notNull().default([]),
  rejectionReason: text("rejection_reason"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [uniqueIndex("vendors_shop_uq").on(t.shopId), uniqueIndex("vendors_pvid_uq").on(t.providerVendorId)]);

export const products = pgTable("products", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  categoryId: uuid("category_id").references(() => categories.id),
  name: text("name").notNull(),
  description: text("description"),
  unit: text("unit").notNull().default("1 pc"),
  mrp: money("mrp"),
  price: money("price"),
  isAvailable: boolean("is_available").notNull().default(true),
  isDeleted: boolean("is_deleted").notNull().default(false),
  sponsored: boolean("sponsored").notNull().default(false),
  createdAt: created(),
}, (t) => [index("products_shop_idx").on(t.shopId), index("products_cat_idx").on(t.categoryId), index("products_name_idx").on(t.name)]);

export const productImages = pgTable("product_images", {
  id: pk(),
  productId: uuid("product_id").notNull().references(() => products.id),
  url: text("url").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => [index("product_images_idx").on(t.productId)]);

export const inventory = pgTable("inventory", {
  productId: uuid("product_id").primaryKey().references(() => products.id),
  quantity: integer("quantity").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const carts = pgTable("carts", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  shopId: uuid("shop_id").references(() => shops.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("carts_user_uq").on(t.userId)]);

export const cartItems = pgTable("cart_items", {
  id: pk(),
  cartId: uuid("cart_id").notNull().references(() => carts.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  quantity: integer("quantity").notNull().default(1),
}, (t) => [uniqueIndex("cart_items_uq").on(t.cartId, t.productId)]);

// ───────────────────────── Orders ─────────────────────────
export const orders = pgTable("orders", {
  id: pk(),
  orderNo: text("order_no").notNull(),
  customerId: uuid("customer_id").notNull().references(() => users.id),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  partnerId: uuid("partner_id"), // delivery partner (set once a driver accepts)
  addressSnapshot: jsonb("address_snapshot").$type<{
    line1: string; landmark?: string | null; village?: string | null; city?: string | null; pincode?: string | null; lat?: number | null; lng?: number | null;
  }>().notNull(),
  contactPhone: text("contact_phone").notNull(),
  instructions: text("instructions"),
  status: text("status").$type<OrderStatus>().notNull(),
  paymentMethod: text("payment_method").$type<"ONLINE" | "COD">().notNull(),
  paymentStatus: text("payment_status")
    .$type<"PENDING" | "PAID" | "FAILED" | "COD_PENDING" | "COD_COLLECTED" | "REFUND_PENDING" | "REFUNDED">().notNull(),
  mrpTotal: money("mrp_total"),
  discountTotal: money("discount_total"),
  subtotal: money("subtotal"),
  taxAmount: money("tax_amount"),
  deliveryFee: money("delivery_fee"),
  total: money("total"),
  commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  commissionSource: text("commission_source").notNull().default("GLOBAL"),
  commissionAmount: money("commission_amount"),
  merchantNet: money("merchant_net"),
  driverEarning: money("driver_earning"),
  platformDeliveryShare: money("platform_delivery_share"),
  distanceKm: doublePrecision("distance_km").notNull().default(0),
  deliveryOtp: text("delivery_otp").notNull(),
  cancelReason: text("cancel_reason"),
  cancelledBy: text("cancelled_by"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  pickedUpAt: timestamp("picked_up_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [
  uniqueIndex("orders_no_uq").on(t.orderNo), index("orders_customer_idx").on(t.customerId, t.createdAt),
  index("orders_shop_idx").on(t.shopId, t.status), index("orders_partner_idx").on(t.partnerId, t.status),
]);

export const orderItems = pgTable("order_items", {
  id: pk(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  name: text("name").notNull(),
  unit: text("unit"),
  unitPrice: money("unit_price"),
  mrp: money("mrp"),
  quantity: integer("quantity").notNull(),
  lineTotal: money("line_total"),
}, (t) => [index("order_items_order_idx").on(t.orderId)]);

export const orderStatusHistory = pgTable("order_status_history", {
  id: pk(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  status: text("status").notNull(),
  actorId: uuid("actor_id"),
  actorRole: text("actor_role"),
  note: text("note"),
  createdAt: created(),
}, (t) => [index("osh_order_idx").on(t.orderId, t.createdAt)]);

// ───────────────────────── Payments ─────────────────────────
export const payments = pgTable("payments", {
  id: pk(),
  purpose: text("purpose").$type<"ORDER" | "DRIVER_SETTLEMENT">().notNull(),
  orderId: uuid("order_id").references(() => orders.id),
  driverSettlementId: uuid("driver_settlement_id"),
  provider: text("provider").notNull(),
  gatewayOrderId: text("gateway_order_id").notNull(),
  providerPaymentId: text("provider_payment_id"),
  paymentSessionId: text("payment_session_id"),
  amount: money("amount"),
  currency: text("currency").notNull().default("INR"),
  status: text("status").$type<"CREATED" | "PENDING" | "SUCCESS" | "FAILED" | "REFUNDED">().notNull().default("CREATED"),
  method: text("method"),
  qrImage: text("qr_image"),
  upiIntent: text("upi_intent"),
  failureReason: text("failure_reason"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [uniqueIndex("payments_gw_uq").on(t.gatewayOrderId), index("payments_order_idx").on(t.orderId), uniqueIndex("payments_provider_pid_uq").on(t.providerPaymentId)]);

export const paymentSplits = pgTable("payment_splits", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  orderId: uuid("order_id").references(() => orders.id),
  beneficiary: text("beneficiary").$type<"VENDOR" | "PLATFORM">().notNull(),
  vendorId: uuid("vendor_id").references(() => vendors.id),
  amount: money("amount"),
  status: text("status").notNull().default("PLANNED"),
  createdAt: created(),
}, (t) => [index("splits_payment_idx").on(t.paymentId)]);

export const webhookEvents = pgTable("webhook_events", {
  id: pk(),
  provider: text("provider").notNull(),
  eventId: text("event_id").notNull(),
  type: text("type"),
  payload: jsonb("payload").notNull(),
  result: text("result"),
  receivedAt: created(),
}, (t) => [uniqueIndex("webhook_event_uq").on(t.provider, t.eventId)]);

export const refunds = pgTable("refunds", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  amount: money("amount"),
  reason: text("reason"),
  status: text("status").$type<"REQUESTED" | "PROCESSED" | "REJECTED" | "FAILED">().notNull().default("REQUESTED"),
  providerRefundId: text("provider_refund_id"),
  processedBy: uuid("processed_by"),
  createdAt: created(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
}, (t) => [uniqueIndex("refunds_order_uq").on(t.orderId)]);

export const shopCommissions = pgTable("shop_commissions", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  baseAmount: money("base_amount"),
  ratePct: numeric("rate_pct", { precision: 5, scale: 2 }).notNull(),
  amount: money("amount"),
  source: text("source").notNull(),
  status: text("status").notNull().default("ACCRUED"), // ACCRUED | VOID
  createdAt: created(),
}, (t) => [uniqueIndex("shop_commissions_order_uq").on(t.orderId)]);

export const shopSettlements = pgTable("shop_settlements", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  amount: money("amount"),
  status: text("status").$type<"PENDING" | "COMPLETED" | "FAILED" | "VOID">().notNull().default("PENDING"),
  reference: text("reference"),
  settledAt: timestamp("settled_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [uniqueIndex("shop_settlements_order_uq").on(t.orderId), index("shop_settlements_shop_idx").on(t.shopId, t.status)]);

/** Cash collected by drivers on COD orders that belongs to the merchant. Kept apart from driver/platform money. */
export const merchantCashLedger = pgTable("merchant_cash_ledger", {
  id: pk(),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  partnerId: uuid("partner_id").notNull(),
  amount: money("amount"),
  status: text("status").$type<"PENDING" | "HANDED_OVER" | "DISPUTED">().notNull().default("PENDING"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [uniqueIndex("mcl_order_uq").on(t.orderId), index("mcl_shop_idx").on(t.shopId, t.status)]);

// ───────────────────────── Delivery partners ─────────────────────────
export const deliveryPartners = pgTable("delivery_partners", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  fullName: text("full_name").notNull(),
  vehicleType: text("vehicle_type").notNull(),
  vehicleNumber: text("vehicle_number"),
  licenceNumber: text("licence_number"),
  address: text("address"),
  upiId: text("upi_id"),
  bankAccountLast4: text("bank_account_last4"),
  bankIfsc: text("bank_ifsc"),
  photoUrl: text("photo_url"),
  status: text("status").$type<"PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED">().notNull().default("PENDING"),
  rejectReason: text("reject_reason"),
  isOnline: boolean("is_online").notNull().default(false),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  locationUpdatedAt: timestamp("location_updated_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [uniqueIndex("dp_user_uq").on(t.userId), index("dp_online_idx").on(t.status, t.isOnline)]);

export const driverDocuments = pgTable("driver_documents", {
  id: pk(),
  partnerId: uuid("partner_id").notNull().references(() => deliveryPartners.id),
  type: text("type").notNull(),
  fileUrl: text("file_url").notNull(),
  status: text("status").notNull().default("PENDING"),
  createdAt: created(),
});

export const deliveryAssignments = pgTable("delivery_assignments", {
  id: pk(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  partnerId: uuid("partner_id").notNull().references(() => deliveryPartners.id),
  status: text("status").$type<"OFFERED" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "CANCELLED" | "COMPLETED">().notNull().default("OFFERED"),
  radiusKm: doublePrecision("radius_km").notNull().default(0),
  distanceKm: doublePrecision("distance_km").notNull().default(0),
  offeredAt: timestamp("offered_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
}, (t) => [index("da_order_idx").on(t.orderId, t.status), index("da_partner_idx").on(t.partnerId, t.status)]);

export const driverWallets = pgTable("driver_wallets", {
  partnerId: uuid("partner_id").primaryKey().references(() => deliveryPartners.id),
  outstandingDues: money("outstanding_dues"), // driver owes the platform
  earningsPayable: money("earnings_payable"), // platform owes driver (online orders)
  totalEarned: money("total_earned"),
  totalSettled: money("total_settled"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const driverTransactions = pgTable("driver_transactions", {
  id: pk(),
  partnerId: uuid("partner_id").notNull().references(() => deliveryPartners.id),
  orderId: uuid("order_id").references(() => orders.id),
  type: text("type").$type<"DELIVERY_EARNING" | "PLATFORM_DUE" | "SETTLEMENT" | "ADJUSTMENT" | "PAYOUT">().notNull(),
  earningAmount: money("earning_amount"),
  duesDelta: money("dues_delta"),
  duesAfter: money("dues_after"),
  note: text("note"),
  createdAt: created(),
}, (t) => [index("dtx_partner_idx").on(t.partnerId, t.createdAt)]);

export const driverCashCollections = pgTable("driver_cash_collections", {
  id: pk(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  partnerId: uuid("partner_id").notNull().references(() => deliveryPartners.id),
  totalCollected: money("total_collected"),
  productAmount: money("product_amount"),
  deliveryFee: money("delivery_fee"),
  driverEarning: money("driver_earning"),
  platformDeliveryShare: money("platform_delivery_share"),
  shopCommission: money("shop_commission"),
  merchantNet: money("merchant_net"),
  platformDue: money("platform_due"),
  createdAt: created(),
}, (t) => [uniqueIndex("dcc_order_uq").on(t.orderId), index("dcc_partner_idx").on(t.partnerId)]);

export const driverSettlements = pgTable("driver_settlements", {
  id: pk(),
  partnerId: uuid("partner_id").notNull().references(() => deliveryPartners.id),
  amount: money("amount"),
  status: text("status").$type<"PENDING" | "VERIFIED" | "FAILED" | "DISPUTED" | "WAIVED">().notNull().default("PENDING"),
  paymentId: uuid("payment_id"),
  receiptNo: text("receipt_no"),
  note: text("note"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("ds_partner_idx").on(t.partnerId, t.status)]);

// ───────────────────────── Ledger / audit / misc ─────────────────────────
/** Append-only platform ledger. `amount` is signed; reversals are posted as negative rows. */
export const platformTransactions = pgTable("platform_transactions", {
  id: pk(),
  ledger: text("ledger").notNull(),
  amount: money("amount"),
  orderId: uuid("order_id"),
  shopId: uuid("shop_id"),
  partnerId: uuid("partner_id"),
  paymentId: uuid("payment_id"),
  description: text("description"),
  createdAt: created(),
}, (t) => [index("ptx_ledger_idx").on(t.ledger, t.createdAt), index("ptx_order_idx").on(t.orderId)]);

export const notifications = pgTable("notifications", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  data: jsonb("data"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("notif_user_idx").on(t.userId, t.createdAt)]);

export const reviews = pgTable("reviews", {
  id: pk(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  customerId: uuid("customer_id").notNull().references(() => users.id),
  shopId: uuid("shop_id").notNull().references(() => shops.id),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  createdAt: created(),
}, (t) => [uniqueIndex("reviews_order_uq").on(t.orderId)]);

export const supportTickets = pgTable("support_tickets", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => users.id),
  orderId: uuid("order_id"),
  settlementId: uuid("settlement_id"),
  type: text("type").notNull().default("GENERAL"), // GENERAL | ORDER | PAYMENT | DRIVER_SETTLEMENT_DISPUTE
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").$type<"OPEN" | "RESOLVED" | "REJECTED">().notNull().default("OPEN"),
  resolution: text("resolution"),
  resolvedBy: uuid("resolved_by"),
  createdAt: created(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => [index("tickets_status_idx").on(t.status)]);

export const auditLogs = pgTable("audit_logs", {
  id: pk(),
  actorId: uuid("actor_id"),
  actorRole: text("actor_role"),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  meta: jsonb("meta"),
  createdAt: created(),
}, (t) => [index("audit_created_idx").on(t.createdAt)]);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export { fkUuid as _fk };
