"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useAuth } from "@/components/AuthProvider";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { ApiError, messagesApi, publicApi, userApi } from "@/lib/api";
import { formatDate, formatSignedINR } from "@/lib/format";
import type {
  BrokerOption,
  DirectMessage,
  LinkedBroker,
  PnLRecord,
} from "@/lib/types";

interface GroupPublishPnlModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  groupName: string;
  autoSyncBroker?: string | null;
  onAutoSyncConsumed?: () => void;
  onShared: (msg: DirectMessage) => void;
}

const FALLBACK_BROKERS: BrokerOption[] = [
  {
    key: "upstox",
    name: "Upstox",
    status: "available",
    detail: "Log in with Upstox and read today's realised P&L from your positions.",
  },
  {
    key: "angel_one",
    name: "Angel One",
    status: "available",
    detail: "Connect with Angel One Publisher Login and fetch today's realised P&L.",
  },
  {
    key: "zerodha",
    name: "Zerodha",
    status: "coming_soon",
    detail: "Broker-side P&L import is on the way.",
  },
  {
    key: "groww",
    name: "Groww",
    status: "coming_soon",
    detail: "Broker-side P&L import is on the way.",
  },
];

export function GroupPublishPnlModal({
  open,
  onClose,
  conversationId,
  groupName,
  autoSyncBroker,
  onAutoSyncConsumed,
  onShared,
}: GroupPublishPnlModalProps) {
  const { user, refresh: refreshAuth } = useAuth();
  const [mode, setMode] = useState<"broker" | "manual">("broker");
  const [brokers, setBrokers] = useState<BrokerOption[]>(FALLBACK_BROKERS);
  const [links, setLinks] = useState<LinkedBroker[]>([]);
  const [selectedBroker, setSelectedBroker] = useState("upstox");
  const [sessionExpired, setSessionExpired] = useState(false);

  const [recentRecords, setRecentRecords] = useState<PnLRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [amount, setAmount] = useState("");
  const [trades, setTrades] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setError(null);
      setSessionExpired(false);
      setLoadingData(true);
      void Promise.allSettled([
        publicApi.supportedBrokers(),
        userApi.brokers(),
        userApi.myRecords(),
      ])
        .then(([catRes, linksRes, recsRes]) => {
          if (cancelled) return;
          if (catRes.status === "fulfilled" && catRes.value.length > 0) {
            setBrokers(catRes.value);
          }
          if (linksRes.status === "fulfilled") {
            const activeLinks = linksRes.value ?? [];
            setLinks(activeLinks);
            const firstActive = activeLinks.find((l) => l.is_active);
            if (firstActive) {
              setSelectedBroker(
                firstActive.broker_name.toLowerCase().replace(/\s+/g, "_"),
              );
            }
          }
          if (recsRes.status === "fulfilled") {
            setRecentRecords((recsRes.value ?? []).slice(0, 3));
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingData(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !autoSyncBroker) return;
    let cancelled = false;
    const brokerToSync = autoSyncBroker;
    onAutoSyncConsumed?.();
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setMode("broker");
      setSelectedBroker(brokerToSync);
      setBusy(true);
      setError(null);
      try {
        const res = await userApi.syncPnl(brokerToSync);
        if (!res.record?.record_id) {
          throw new Error(res.message || "No P&L record returned from broker.");
        }
        await refreshAuth();
        const sent = await messagesApi.sendToConversation(conversationId, {
          message_type: "pnl",
          pnl_record_id: res.record.record_id,
          body: res.record.notes?.trim() || "",
        });
        if (!cancelled) {
          onShared(sent);
          onClose();
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Connected broker, but could not fetch today's P&L. Click Fetch to retry.",
          );
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, autoSyncBroker, conversationId, onAutoSyncConsumed, onClose, onShared, refreshAuth]);

  if (!open || typeof document === "undefined") return null;

  const chosen = brokers.find((b) => b.key === selectedBroker) ?? brokers[0];
  const brokerLabel = chosen?.name ?? "broker";
  const canFetch = chosen?.status === "available";
  const linked =
    links.find(
      (l) =>
        l.is_active &&
        l.broker_name.toLowerCase().replace(/\s+/g, "_") === selectedBroker,
    ) ?? null;

  async function shareRecord(recordId: string, caption?: string) {
    const sent = await messagesApi.sendToConversation(conversationId, {
      message_type: "pnl",
      pnl_record_id: recordId,
      body: caption?.trim() || "",
    });
    onShared(sent);
    onClose();
  }

  async function handleConnectBroker() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          "netpnl.broker_return_context",
          JSON.stringify({
            path: window.location.pathname,
            conversationId,
            broker: selectedBroker,
          }),
        );
      }
      const { authorization_url } =
        await userApi.brokerAuthorizeUrl(selectedBroker);
      window.location.href = authorization_url;
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : `Could not start ${brokerLabel} login. Please try again.`,
      );
      setBusy(false);
    }
  }

  async function handleBrokerSync() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await userApi.syncPnl(selectedBroker);
      if (!res.record?.record_id) {
        throw new Error(
          res.message || `No P&L record returned from ${brokerLabel}.`,
        );
      }
      await refreshAuth();
      await shareRecord(res.record.record_id, res.record.notes ?? undefined);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const expired =
        apiErr?.status === 401 ||
        /session has expired/i.test(apiErr?.message ?? "");
      if (expired) {
        setSessionExpired(true);
        setError(
          `Your ${brokerLabel} session has expired. Click Reconnect to sign in again.`,
        );
      } else {
        setSessionExpired(false);
        setError(
          apiErr?.message ??
            `Could not fetch P&L from ${brokerLabel}. Please try again.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (user?.is_manual_blocked) {
      setError(
        "Your account is blocked from posting manual P&L entries. Please connect a verified broker.",
      );
      return;
    }
    const val = Number(amount);
    if (!Number.isFinite(val) || val === 0) {
      setError("Enter a non-zero P&L amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const rec = await userApi.publishPnl({
        net_pnl: val,
        trade_count: trades ? Math.max(0, parseInt(trades, 10) || 0) : 0,
        notes: notes.trim() || null,
      });
      await shareRecord(rec.record_id, notes.trim() || undefined);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not publish P&L to group.",
      );
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="card flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-4 py-3 text-white">
          <div className="min-w-0">
            <h3 className="truncate text-[14px] font-bold">
              Publish P&amp;L to {groupName}
            </h3>
            <p className="text-[11px] text-blue-200/85">
              Broker-verified P&amp;L counts toward cumulative group P&amp;L
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <p className="rounded-xl border border-loss/30 bg-loss-soft px-3 py-2 text-[12px] font-medium text-loss">
              {error}
            </p>
          )}

          {/* Quick Share Recent Published Day */}
          {!loadingData && recentRecords.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Quick Share Recent P&amp;L
              </p>
              <div className="space-y-1.5">
                {recentRecords.map((d) => (
                  <button
                    key={d.record_id}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await shareRecord(d.record_id, d.notes ?? undefined);
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : "Could not share P&L.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface-alt/60 px-3 py-2 text-left transition-colors hover:border-brand/50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-foreground">
                          {formatDate(d.date)}
                        </span>
                        {d.is_verified ? (
                          <VerifiedBadge size="sm" label="" />
                        ) : (
                          <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">
                            Self-Reported
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-muted">
                        {d.trade_count} trades
                        {d.notes ? ` · ${d.notes}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`numeric text-[13px] font-bold ${
                          d.net_pnl >= 0 ? "text-profit" : "text-loss"
                        }`}
                      >
                        {formatSignedINR(d.net_pnl)}
                      </span>
                      <span className="rounded-lg bg-brand px-2 py-1 text-[10.5px] font-semibold text-white">
                        Share
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Tabs: Fetch from Broker vs Manual Entry */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface-alt p-1">
            <button
              type="button"
              onClick={() => {
                setMode("broker");
                setError(null);
              }}
              className={`rounded-lg py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                mode === "broker"
                  ? "bg-brand text-white"
                  : "text-ink-soft hover:text-foreground"
              }`}
            >
              ✓ Fetch from Broker
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("manual");
                setError(null);
              }}
              className={`rounded-lg py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                mode === "manual"
                  ? "bg-brand text-white"
                  : "text-ink-soft hover:text-foreground"
              }`}
            >
              ✎ Manual Entry
            </button>
          </div>

          {mode === "broker" ? (
            <div className="space-y-3">
              {/* Broker Selector Grid (same as /publish) */}
              <div className="grid grid-cols-2 gap-2">
                {brokers.map((b) => {
                  const active = b.key === selectedBroker;
                  const isAvailable = b.status === "available";
                  const isBLinked = links.some(
                    (l) =>
                      l.is_active &&
                      l.broker_name.toLowerCase().replace(/\s+/g, "_") === b.key,
                  );
                  return (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => {
                        setSelectedBroker(b.key);
                        setSessionExpired(false);
                        setError(null);
                      }}
                      className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? "border-brand bg-brand-soft/45"
                          : "border-line bg-surface-alt/50 hover:border-brand/40"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="text-[12.5px] font-bold text-foreground">
                          {b.name}
                        </span>
                        {isBLinked ? (
                          <span className="rounded-full bg-profit-soft px-1.5 py-0.5 text-[9.5px] font-bold text-profit">
                            Connected
                          </span>
                        ) : !isAvailable ? (
                          <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">
                            Soon
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-line bg-surface-alt/50 p-3.5 space-y-3">
                <p className="text-[12px] text-ink-soft leading-relaxed">
                  {chosen?.detail}
                </p>

                {!canFetch ? (
                  <p className="rounded-lg bg-surface-sunken px-3 py-2 text-center text-[11.5px] font-semibold text-muted">
                    {brokerLabel} integration is coming soon.
                  </p>
                ) : linked && !sessionExpired ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>
                        Linked:{" "}
                        <strong className="text-foreground">
                          {linked.broker_legal_name || brokerLabel}
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleConnectBroker()}
                        className="font-semibold text-brand hover:underline cursor-pointer"
                      >
                        Reconnect
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBrokerSync()}
                      className="w-full rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
                    >
                      {busy
                        ? `Fetching ${brokerLabel} P&L...`
                        : `Fetch ${brokerLabel} P&L & Share`}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConnectBroker()}
                    className="w-full rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
                  >
                    {busy
                      ? `Connecting to ${brokerLabel}...`
                      : sessionExpired
                        ? `Reconnect ${brokerLabel}`
                        : `Connect ${brokerLabel} & Fetch P&L`}
                  </button>
                )}
              </div>
            </div>
          ) : user?.is_manual_blocked ? (
            <div className="rounded-xl border border-loss/30 bg-loss-soft/20 p-4 space-y-2">
              <p className="text-[12.5px] font-bold text-loss">
                🚫 Manual P&amp;L Posting Blocked
              </p>
              <p className="text-[12px] text-ink-soft">
                Use the <strong>Fetch from Broker</strong> tab to share verified
                broker P&amp;L.
              </p>
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft">
                  Today&apos;s Net P&amp;L (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 12500 or -4200"
                  className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] font-semibold outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft">
                  Trade Count (optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={trades}
                  onChange={(e) => setTrades(e.target.value)}
                  placeholder="e.g. 6"
                  className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft">
                  Note / Setup (optional)
                </label>
                <input
                  type="text"
                  maxLength={280}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Nifty VWAP breakout"
                  className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[12.5px] outline-none focus:border-brand"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !amount.trim()}
                className="w-full rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
              >
                {busy ? "Publishing..." : "Publish & Share to Group"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
