import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { getMiniApps, recentAppIds, type MiniApp } from "./miniApps";

const STORAGE_KEY = "minigo.miniapp.usage.v1";

type UsageState = {
  recent: string[];
  counts: Record<string, number>;
};

let cache: UsageState = { recent: [], counts: {} };
let loaded = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

async function hydrate() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<UsageState>;
    cache = {
      recent: Array.isArray(parsed.recent) ? parsed.recent.filter((x): x is string => typeof x === "string") : [],
      counts: parsed.counts && typeof parsed.counts === "object" ? parsed.counts : {},
    };
    notify();
  } catch {
    // Ignore storage read errors and fall back to defaults.
  }
}

export function recordAppLaunch(appId: string) {
  const nextRecent = [appId, ...cache.recent.filter((id) => id !== appId)].slice(0, 12);
  const nextCounts = { ...cache.counts, [appId]: (cache.counts[appId] ?? 0) + 1 };
  cache = { recent: nextRecent, counts: nextCounts };
  notify();
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cache)).catch(() => {});
}

function useUsageState(): UsageState {
  const [, setTick] = useState(0);
  useEffect(() => {
    hydrate();
    const onChange = () => setTick((t) => t + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  return cache;
}

function fillWithDefaults(primary: string[], limit: number): string[] {
  const out: string[] = [];
  for (const id of [...primary, ...recentAppIds]) {
    if (!out.includes(id)) out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

export function useRecentMiniApps(limit = 4): MiniApp[] {
  const usage = useUsageState();
  return getMiniApps(fillWithDefaults(usage.recent, limit));
}

export function useMostUsedMiniApps(limit = 4): MiniApp[] {
  const usage = useUsageState();
  const byCount = Object.entries(usage.counts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  return getMiniApps(fillWithDefaults(byCount, limit));
}
