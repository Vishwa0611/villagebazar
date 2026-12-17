import { db } from "@/db";
import { auditLogs, notifications, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { Exec } from "@/lib/tx";

type N = { type: string; title: string; body: string; data?: Record<string, unknown> };

/**
 * Stores an in-app notification (delivered to clients by polling /notifications) and forwards a push.
 * FCM: wire `sendPush` to Firebase Cloud Messaging (HTTP v1) once FCM credentials are configured.
 */
export async function notify(userId: string | null | undefined, n: N, exec: Exec = db) {
  if (!userId) return;
  await exec.insert(notifications).values({ userId, type: n.type, title: n.title, body: n.body, data: n.data ?? null });
  void sendPush(userId, n).catch(() => {});
}

async function sendPush(userId: string, n: N) {
  if (!process.env.FCM_SERVICE_ACCOUNT_JSON) return; // not configured – in-app notifications only
  const [u] = await db.select({ t: users.fcmToken }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u?.t) return;
  // TODO(FCM): exchange the service account for an OAuth token and POST to
  // https://fcm.googleapis.com/v1/projects/<id>/messages:send with { message: { token, notification: { title, body } } }
  void n;
}

export async function audit(
  actor: { id: string; role: string } | null,
  action: string, entity?: string, entityId?: string, meta?: Record<string, unknown>, exec: Exec = db,
) {
  await exec.insert(auditLogs).values({ actorId: actor?.id ?? null, actorRole: actor?.role ?? "SYSTEM", action, entity, entityId, meta: meta ?? null });
}
