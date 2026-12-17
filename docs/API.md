# REST API (v1)

Base path `/api/v1`. JSON in/out. Errors: `{ "error": "message", ...extra }` with 400 (validation), 401 (login needed), 403 (role), 404, 409 (state conflict), 429 (rate limit).
Auth: `Authorization: Bearer <jwt>` (also accepted: `vk_token` cookie). Get a token via OTP.

Roles: `CUSTOMER`, `SHOPKEEPER`, `DELIVERY_PARTNER`, `ADMIN`, `SUPER_ADMIN`. Money values are strings with 2 decimals.

## Auth & profile
| Method | Path | Auth | Body / notes |
|---|---|---|---|
| POST | `auth/request-otp` | – | `{phone}` (10 digits, starts 6-9). Rate limited. Returns `devOtp` only when `EXPOSE_DEV_OTP=true` outside production; returns 503 until an SMS provider is wired otherwise |
| POST | `auth/verify-otp` | – | `{phone, otp, mode?: login|register, name?, role?}` → `{token, user, isNew}`. Mode defaults to login; login rejects unknown numbers, while registration requires `name` and a non-admin `role` |
| GET/PATCH | `me` | any | `{name?, language?, fcmToken?}` |
| GET | `notifications`, POST `notifications/read` | any | |
| POST | `uploads` | any | multipart `file`, `kind=image|document` (documents are private). JPG/PNG/WebP(/PDF), ≤5 MB. Shop/driver documents must reference the caller's own private upload |
| GET | `files/:name`, `files/private/:name` | – / owner or admin | |

## Catalog (public)
`GET config` (includes `paymentMode`, `simulatorAllowed`, `devOtpAllowed`, `demo`), `categories`, `localities`, `home?lat&lng`, `shops?lat&lng&category&sort=distance|popularity|rating&q`, `shops/:id`, `products?q&category&shopId&ids&lat&lng`, `products/:id`.

## Customer
| Method | Path | Notes |
|---|---|---|
| GET/POST | `addresses` | `{label,line1,landmark?,village?,city?,pincode?,lat,lng,contactPhone?}`; DELETE `addresses/:id` |
| GET | `cart?addressId=` | items, delivery fee, tax, total, `problems[]`, `canCheckout` |
| POST | `cart/items` | `{productId, quantity, replace?}` → 409 `DIFFERENT_SHOP` if another shop's items exist |
| PUT | `cart/items/:productId` | `{quantity}` (0 removes). DELETE `cart` clears |
| POST | `orders` | `{addressId, contactPhone, instructions?, paymentMethod: ONLINE|COD}` → `{orderId, payment?}` |
| GET | `orders`, `orders/:id` | detail incl. history, driver, delivery OTP |
| POST | `orders/:id/cancel` | only before the shop accepts |
| POST | `orders/:id/pay` | (re)create online payment (QR + UPI intent) |
| GET | `orders/:id/payment-status` | poll; server verifies with the gateway |
| POST | `orders/:id/review` | `{rating 1-5, comment?}` after delivery |
| POST | `support/tickets`, GET `support/tickets`, POST `contact` | |

## Payments
| POST `payments/webhook` | gateway → server. Headers `x-webhook-timestamp`, `x-webhook-signature` = base64(HMAC-SHA256(timestamp + rawBody, secret)). 401 on bad signature; duplicate events return `duplicate-ignored` |
|---|---|
| POST `payments/simulate` | **development simulator only**: `{paymentId, outcome: SUCCESS|FAILED|SUCCESS_TWICE}` – builds & signs a webhook server-side; disabled in production |

## Shopkeeper (`/shop/*`, role SHOPKEEPER)
`POST register`, `GET/PATCH me`, `POST documents`, `POST payment-account`, `POST payment-account/sync`, `GET dashboard`, `GET/POST products`, `PATCH/DELETE products/:id`, `GET orders?view=active|history`, `POST orders/:id/action {ACCEPT|PREPARING|READY}`, `POST orders/:id/reject {reason}`, `GET finance`, `POST cash/:orderId/confirm`, `GET statement.csv`.

## Delivery partner (`/driver/*`, role DELIVERY_PARTNER)
`POST register`, `GET me`, `POST status {online,lat?,lng?}`, `POST location`, `GET offers`, `POST offers/:id/accept|decline`, `GET active`, `POST orders/:id/pickup`, `POST orders/:id/deliver {otp}`, `GET history`, `GET wallet`, `POST settle`, `GET settlements/:id`.

## Admin (`/admin/*`, roles ADMIN, SUPER_ADMIN)
`GET stats`; shops: `GET shops`, `GET shops/:id`, `POST shops/:id/action`, `PATCH shops/:id/commission`, `POST shops/:id/vendor` (simulator workflow), `POST shops/:id/vendor-sync`, `POST shops/:id/subscription-charge`;
drivers: `GET drivers`, `GET drivers/:id`, `POST drivers/:id/action`, `POST drivers/:id/adjust`;
orders: `GET orders`, `GET orders/:id`, `POST orders/:id/cancel`;
finance: `GET finance`, `GET ledger?ledger=`, `GET shop-settlements`, `POST shop-settlements/:id/complete`, `GET merchant-cash`, `GET refunds`, `POST refunds/:id/process`, `GET payments`;
disputes: `GET tickets`, `POST tickets/:id/resolve`;
config: `GET/PUT settings`, `GET/POST categories`, `PATCH categories/:id`, `GET users`, `PATCH users/:id/status`, `GET audit-logs`.

## State machines
Order: `PENDING_PAYMENT → NEW → ACCEPTED → PREPARING → READY_FOR_PICKUP → PICKED_UP → DELIVERED`; `CANCELLED` allowed from `PENDING_PAYMENT/NEW` (customer), `NEW` (shop), up to `READY_FOR_PICKUP` (admin).
Vendor: `NOT_SUBMITTED → VERIFICATION_PENDING → KYC_PENDING → VERIFIED → ACTIVE` (or `REJECTED` / `SUSPENDED`).
Driver settlement: `PENDING → VERIFIED` (gateway-confirmed) | `FAILED` | `DISPUTED → VERIFIED/WAIVED/FAILED` (admin).
