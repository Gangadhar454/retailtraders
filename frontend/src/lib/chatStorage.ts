import type { DirectMessage } from "@/lib/types";

const OUTBOX_PREFIX = "netpnl_outbox_v1:";
const THREAD_CACHE_PREFIX = "netpnl_thread_cache_v1:";
const MAX_CACHED_MESSAGES = 50;
const MAX_OUTBOX_ITEMS = 50;

export interface OutboxItem {
  client_msg_id: string;
  convId: string | null;
  username: string | null;
  body: string;
  reply_to_id?: string | null;
  created_at: string;
  status: "sending" | "failed";
  attempts: number;
}

export function generateClientMsgId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadOutbox(userId: string): OutboxItem[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = window.localStorage.getItem(`${OUTBOX_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OutboxItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOutbox(userId: string, items: OutboxItem[]): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    const trimmed = items.slice(-MAX_OUTBOX_ITEMS);
    if (trimmed.length === 0) {
      window.localStorage.removeItem(`${OUTBOX_PREFIX}${userId}`);
    } else {
      window.localStorage.setItem(`${OUTBOX_PREFIX}${userId}`, JSON.stringify(trimmed));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertOutboxItem(userId: string, item: OutboxItem): void {
  const existing = loadOutbox(userId);
  const idx = existing.findIndex((i) => i.client_msg_id === item.client_msg_id);
  if (idx !== -1) {
    existing[idx] = item;
  } else {
    existing.push(item);
  }
  saveOutbox(userId, existing);
}

export function removeOutboxItem(userId: string, clientMsgId: string): void {
  const existing = loadOutbox(userId);
  const next = existing.filter((i) => i.client_msg_id !== clientMsgId);
  if (next.length !== existing.length) {
    saveOutbox(userId, next);
  }
}

export function loadThreadCache(userId: string, threadKey: string): DirectMessage[] {
  if (typeof window === "undefined" || !userId || !threadKey) return [];
  try {
    const raw = window.localStorage.getItem(`${THREAD_CACHE_PREFIX}${userId}:${threadKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DirectMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveThreadCache(
  userId: string,
  threadKey: string,
  messages: DirectMessage[],
): void {
  if (typeof window === "undefined" || !userId || !threadKey) return;
  try {
    const real = messages
      .filter((m) => !m.client_status)
      .slice(-MAX_CACHED_MESSAGES);
    if (real.length === 0) return;
    window.localStorage.setItem(
      `${THREAD_CACHE_PREFIX}${userId}:${threadKey}`,
      JSON.stringify(real),
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Returns a fresh AbortSignal that times out after `ms` milliseconds,
 * so stalled mobile TCP connections fail fast into the retry queue.
 */
export function sendTimeoutSignal(ms = 12_000): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}
