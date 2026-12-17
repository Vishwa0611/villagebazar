"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiClientError } from "@/lib/client";
import { HI } from "@/lib/i18n";

export type User = { id: string; phone: string; name: string | null; role: "CUSTOMER" | "SHOPKEEPER" | "DELIVERY_PARTNER" | "ADMIN" | "SUPER_ADMIN"; language: string };
export type Loc = { lat: number; lng: number; label: string };
const DEFAULT_LOC: Loc = { lat: 26.9, lng: 80.95, label: "Rampur (demo area)" };

type Ctx = {
  lang: "en" | "hi"; setLang: (l: "en" | "hi") => void; t: (s: string) => string;
  user: User | null; authLoading: boolean; login: (token: string, u: User) => void; logout: () => Promise<void>; refreshUser: () => Promise<void>;
  loc: Loc; locChosen: boolean; setLoc: (l: Loc) => void; detectGps: () => Promise<Loc>;
  cart: Record<string, number>; cartCount: number; refreshCart: () => Promise<void>;
  addToCart: (productId: string) => Promise<void>; setQty: (productId: string, q: number) => Promise<void>;
};
const C = createContext<Ctx | null>(null);
export const useApp = () => {
  const v = useContext(C);
  if (!v) throw new Error("Providers missing");
  return v;
};

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [lang, setLangState] = useState<"en" | "hi">("en");
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loc, setLocState] = useState<Loc>(DEFAULT_LOC);
  const [locChosen, setLocChosen] = useState(false);
  const [cart, setCart] = useState<Record<string, number>>({});

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const l = localStorage.getItem("vk_lang");
    if (l === "hi" || l === "en") setLangState(l);
    try {
      const raw = localStorage.getItem("vk_loc");
      if (raw) { setLocState(JSON.parse(raw)); setLocChosen(true); }
    } catch { /* ignore */ }
    if (localStorage.getItem("vk_token")) {
      api<{ user: User }>("me").then((r) => setUser(r.user)).catch((e) => { if (e instanceof ApiClientError && e.status === 401) localStorage.removeItem("vk_token"); }).finally(() => setAuthLoading(false));
    } else setAuthLoading(false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const setLang = useCallback((l: "en" | "hi") => { setLangState(l); localStorage.setItem("vk_lang", l); }, []);
  const t = useCallback((s: string) => (lang === "hi" ? HI[s] ?? s : s), [lang]);
  const login = useCallback((token: string, u: User) => { localStorage.setItem("vk_token", token); setUser(u); }, []);
  const logout = useCallback(async () => {
    await api("auth/logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem("vk_token"); setUser(null); setCart({});
    window.location.replace("/");
  }, []);
  const refreshUser = useCallback(async () => { const r = await api<{ user: User }>("me"); setUser(r.user); }, []);
  const setLoc = useCallback((l: Loc) => { setLocState(l); setLocChosen(true); localStorage.setItem("vk_loc", JSON.stringify(l)); }, []);
  const detectGps = useCallback(() => new Promise<Loc>((resolve, reject) => {
    if (!window.isSecureContext) {
      return reject(new Error("GPS requires a secure HTTPS connection. This site is using HTTP; use place search or the map pin, or open the site over HTTPS."));
    }
    if (!navigator.geolocation) return reject(new Error("GPS is not available on this device. Please pick your village instead."));
    navigator.geolocation.getCurrentPosition(
      (p) => { const l = { lat: p.coords.latitude, lng: p.coords.longitude, label: "Current location (GPS)" }; setLoc(l); resolve(l); },
      (error) => reject(new Error(
        error.code === 1 ? "Location access is blocked. Allow it in your browser settings, or search for your place and pin it on the map."
          : error.code === 3 ? "Finding your location timed out. Try again or search for your place and pin it on the map."
          : "Your device could not determine a location. Check device location services, or search for your place and pin it on the map.",
      )),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }), [setLoc]);

  const refreshCart = useCallback(async () => {
    if (!user || user.role !== "CUSTOMER") { setCart({}); return; }
    try {
      const r = await api<{ cart: { empty: boolean; items?: { productId: string; qty: number }[] } }>("cart");
      setCart(r.cart.empty ? {} : Object.fromEntries((r.cart.items ?? []).map((i) => [i.productId, i.qty])));
    } catch { /* offline: keep previous */ }
  }, [user]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refreshCart(); }, [refreshCart]);

  const addToCart = useCallback(async (productId: string) => {
    if (!user) { router.push(`/login?next=${encodeURIComponent(location.pathname)}`); return; }
    try {
      await api("cart/items", { body: { productId, quantity: 1 } });
    } catch (e) {
      if (e instanceof ApiClientError && e.data.code === "DIFFERENT_SHOP") {
        if (confirm(e.message)) await api("cart/items", { body: { productId, quantity: 1, replace: true } });
      } else { alert((e as Error).message); }
    }
    await refreshCart();
  }, [user, router, refreshCart]);
  const setQty = useCallback(async (productId: string, q: number) => {
    try { await api(`cart/items/${productId}`, { method: "PUT", body: { quantity: q } }); } catch (e) { alert((e as Error).message); }
    await refreshCart();
  }, [refreshCart]);

  const cartCount = useMemo(() => Object.values(cart).reduce((a, b) => a + b, 0), [cart]);
  const value: Ctx = { lang, setLang, t, user, authLoading, login, logout, refreshUser, loc, locChosen, setLoc, detectGps, cart, cartCount, refreshCart, addToCart, setQty };
  return <C.Provider value={value}>{children}</C.Provider>;
}

/** Redirect to login when logged out; report `denied` when logged in with the wrong role. */
export function useRequireRole(roles: User["role"][], as: "shop" | "driver" | "admin" | "customer") {
  const { user, authLoading } = useApp();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (!authLoading && !user) router.replace(`/login?as=${as}&next=${encodeURIComponent(path)}`);
  }, [authLoading, user, router, path, as]);
  const ok = !!user && roles.includes(user.role);
  return { user: ok ? user : null, denied: !!user && !ok, loading: authLoading || !user };
}
