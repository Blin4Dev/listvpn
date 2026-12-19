// зимнее оформление: включается в админке (Настройки → Проект → «Зимнее оформление»).
// Флаг приходит в /api/app/config; помним его, чтобы снег был сразу при следующем открытии.
import { useEffect, useState } from "react";
import { fetchConfig } from "./api";

const KEY = "blinvpn_winter";
let current: boolean = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get("winter");
    if (q === "1" || q === "0") return q === "1";
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
let loaded = false;
const subs = new Set<(v: boolean) => void>();

function load(): void {
  if (loaded) return;
  loaded = true;
  void fetchConfig().then((cfg) => {
    if (!cfg || !("winter" in cfg)) return;
    let v = !!cfg.winter;
    try {
      const q = new URLSearchParams(window.location.search).get("winter");
      if (q === "1" || q === "0") v = q === "1";
    } catch { /* ignore */ }
    try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* приватный режим */ }
    if (v !== current) {
      current = v;
      subs.forEach((f) => f(v));
    }
  });
}

/** включена ли зима (реактивно) */
export function useWinter(): boolean {
  const [v, setV] = useState(current);
  useEffect(() => {
    subs.add(setV);
    load();
    setV(current);
    return () => { subs.delete(setV); };
  }, []);
  return v;
}

export function winterOn(): boolean {
  return current;
}
