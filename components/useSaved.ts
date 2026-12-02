"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Opportunity } from "@/lib/types";

export const SAVE_STATUSES = ["Saved", "Applied", "Interviewing", "Selected", "Rejected"] as const;
export type SaveStatus = (typeof SAVE_STATUSES)[number];

export interface SavedItem {
  key: string;
  opp: Opportunity;
  status: SaveStatus;
  savedAt: string; // ISO timestamp
}

type SavedMap = Record<string, SavedItem>;

const STORAGE_KEY = "opportunity-radar.saved.v1";
const EMPTY: SavedMap = {};

/** Stable key for an opportunity across searches (ids change every search). */
export function oppKey(o: Opportunity): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${norm(o.title)}|${norm(o.organization)}`;
}

// ---- tiny localStorage-backed store (shared by every component, synced across tabs)

let cache: SavedMap | null = null;
const listeners = new Set<() => void>();

function load(): SavedMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getSnapshot(): SavedMap {
  cache ??= load();
  return cache;
}

function setAll(next: SavedMap) {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked (private mode): the list still works for this visit.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      cache = load();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Saved opportunities with application status, kept in this browser only (no login). */
export function useSaved() {
  // Server render sees an empty list; the client fills it in after hydration.
  const items = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

  const toggle = useCallback((o: Opportunity) => {
    const key = oppKey(o);
    const next = { ...getSnapshot() };
    if (next[key]) delete next[key];
    else next[key] = { key, opp: o, status: "Saved", savedAt: new Date().toISOString() };
    setAll(next);
  }, []);

  const setStatus = useCallback((o: Opportunity, status: SaveStatus) => {
    const key = oppKey(o);
    const prev = getSnapshot();
    const existing = prev[key] ?? { key, opp: o, status, savedAt: new Date().toISOString() };
    setAll({ ...prev, [key]: { ...existing, status } });
  }, []);

  const statusOf = useCallback((o: Opportunity): SaveStatus | null => items[oppKey(o)]?.status ?? null, [items]);

  return { items, list: Object.values(items), toggle, setStatus, statusOf };
}
