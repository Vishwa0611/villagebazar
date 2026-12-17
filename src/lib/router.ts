import { ZodError, type ZodType } from "zod";
import { getAuthUser, type AuthUser } from "@/lib/auth";
import { rateLimit } from "@/lib/ratelimit";
import type { Role } from "@/db/schema";

export class ApiError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export type Ctx = {
  req: Request;
  url: URL;
  params: Record<string, string>;
  user: AuthUser | null;
  ip: string;
  /** Parse + validate JSON body */
  body: <T>(schema: ZodType<T>) => Promise<T>;
  /** Auth user, guaranteed (route declared with roles/auth) */
  me: AuthUser;
};
type Handler = (c: Ctx) => Promise<unknown> | unknown;
type Access = "public" | "auth" | Role[];
type Route = { method: string; segs: string[]; access: Access; handler: Handler };
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Tiny pattern router used by the catch-all API route files. Pattern: "orders/:id/cancel". */
export class Router {
  private routes: Route[] = [];

  add(method: (typeof METHODS)[number], pattern: string, access: Access, handler: Handler) {
    this.routes.push({ method, segs: pattern.split("/").filter(Boolean), access, handler });
    this.routes.sort((a, b) => a.segs.filter((s) => s.startsWith(":")).length - b.segs.filter((s) => s.startsWith(":")).length);
    return this;
  }
  get = (p: string, a: Access, h: Handler) => this.add("GET", p, a, h);
  post = (p: string, a: Access, h: Handler) => this.add("POST", p, a, h);
  put = (p: string, a: Access, h: Handler) => this.add("PUT", p, a, h);
  patch = (p: string, a: Access, h: Handler) => this.add("PATCH", p, a, h);
  del = (p: string, a: Access, h: Handler) => this.add("DELETE", p, a, h);

  async handle(req: Request, path: string[]): Promise<Response> {
    const url = new URL(req.url);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    try {
      if (!rateLimit(`ip:${ip}`, 600, 60_000)) throw new ApiError(429, "Too many requests. Please slow down.");
      let params: Record<string, string> = {};
      const route = this.routes.find((r) => {
        if (r.method !== req.method || r.segs.length !== path.length) return false;
        const p: Record<string, string> = {};
        for (let i = 0; i < r.segs.length; i++) {
          if (r.segs[i].startsWith(":")) p[r.segs[i].slice(1)] = decodeURIComponent(path[i]);
          else if (r.segs[i] !== path[i]) return false;
        }
        params = p;
        return true;
      });
      if (!route) throw new ApiError(404, "Not found");
      let user: AuthUser | null = null;
      if (route.access !== "public") {
        user = await getAuthUser(req);
        if (!user) throw new ApiError(401, "Please log in");
        if (Array.isArray(route.access) && !route.access.includes(user.role)) throw new ApiError(403, "You do not have access to this");
      } else {
        user = await getAuthUser(req).catch(() => null);
      }
      const ctx: Ctx = {
        req, url, params, user, ip,
        me: user as AuthUser,
        body: async <T,>(schema: ZodType<T>) => {
          let raw: unknown;
          try { raw = await req.json(); } catch { throw new ApiError(400, "Invalid JSON body"); }
          return schema.parse(raw);
        },
      };
      const out = await route.handler(ctx);
      if (out instanceof Response) return out;
      return Response.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
      if (e instanceof ZodError) {
        const msg = e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
        return Response.json({ error: msg }, { status: 400 });
      }
      console.error("API error", req.method, url.pathname, e);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  }

  /** Export Next.js route handlers for a catch-all `[[...path]]` route file. */
  exports() {
    type P = { params: Promise<{ path?: string[] }> };
    const h = async (req: Request, c: P) => this.handle(req, (await c.params).path ?? []);
    return { GET: h, POST: h, PUT: h, PATCH: h, DELETE: h };
  }
}

export const phoneRe = /^[6-9]\d{9}$/;
