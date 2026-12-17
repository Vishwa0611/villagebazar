"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiClientError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown> = {}) {
    super(message);
  }
}

export const getToken = () => (typeof window === "undefined" ? null : localStorage.getItem("vk_token"));

/** Fetch wrapper for the shared REST API. Handles auth header and poor-connectivity errors gracefully. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api/v1/${path}`, {
      method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
      headers: { ...(opts.body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiClientError("No internet connection. Please check your network and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiClientError(data.error ?? "Something went wrong", res.status, data);
  return data as T;
}

export async function uploadFile(file: File, kind: "image" | "document" = "image"): Promise<string> {
  const form = new FormData();
  form.set("file", file);
  form.set("kind", kind);
  const r = await api<{ url: string }>("uploads", { form });
  return r.url;
}

/** Download an authenticated file (e.g. CSV statement). */
export async function download(path: string, filename: string) {
  const res = await fetch(`/api/v1/${path}`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiClientError("Download failed", res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/** Data hook with optional polling (used instead of WebSockets for live order/offer updates). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useApi<T = any>(path: string | null, opts: { interval?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const alive = useRef(true);
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>(path);
      if (alive.current) { setData(d); setError(null); }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(!!path);
    void load();
    const t = opts.interval ? setInterval(() => { if (!document.hidden) void load(); }, opts.interval) : null;
    return () => { alive.current = false; if (t) clearInterval(t); };
  }, [load, opts.interval, path]);
  return { data, error, loading, reload: load };
}

/** Open a private (KYC) document in a new tab using the Bearer token. */
export async function openPrivate(url: string) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiClientError("Could not open file", res.status);
  window.open(URL.createObjectURL(await res.blob()), "_blank");
}
