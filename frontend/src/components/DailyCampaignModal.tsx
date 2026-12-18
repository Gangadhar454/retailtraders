"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

const STORAGE_KEY = "netpnl_daily_promo_seen_date_v1";

function todayIstDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

interface DailyCampaignModalProps {
  onPublishClick?: () => void;
}

export function DailyCampaignModal({ onPublishClick }: DailyCampaignModalProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const seenDate = window.localStorage.getItem(STORAGE_KEY);
        if (seenDate !== todayIstDate()) {
          setOpen(true);
        }
      } catch {
        setOpen(true);
      }
    }, 350);
    return () => clearTimeout(t);
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, todayIstDate());
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 px-4 backdrop-blur-xs"
          onClick={dismiss}
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-campaign-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-line-strong bg-surface text-foreground shadow-2xl"
          >
            {/* Top Upstox-style Alert Header */}
            <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] px-5 py-3.5 text-white">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35">
                  <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5">
                    <path
                      d="M12 2.5l7.5 3v5.6c0 4.7-3.2 8.6-7.5 10.4-4.3-1.8-7.5-5.7-7.5-10.4V5.5l7.5-3z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M8.5 12.2l2.3 2.3 4.7-4.7"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-300">
                    Limited-Time Verified Trader Offer
                  </p>
                  <h2 id="daily-campaign-title" className="text-[15px] font-extrabold leading-tight">
                    Get ₹100 Instant UPI Reward
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={dismiss}
                aria-label="Close announcement"
                className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 transition cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4">
                  <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Eye-catching ₹100 Money & UPI Reward Hero Banner */}
              <div className="relative overflow-hidden rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/15 via-amber-400/10 to-teal-500/15 px-4 py-3.5">
                <div className="flex items-center gap-3.5">
                  <motion.div
                    initial={{ rotate: -8, scale: 0.9 }}
                    animate={{ rotate: [0, -4, 4, 0], scale: 1 }}
                    transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 2.2, ease: "easeInOut" }}
                    className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-amber-400 via-yellow-500 to-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25 ring-2 ring-amber-300/60"
                  >
                    {/* Crisp Banknote + Rupee Coin SVG */}
                    <svg viewBox="0 0 36 36" fill="none" className="h-9 w-9">
                      <rect
                        x="3"
                        y="8"
                        width="30"
                        height="20"
                        rx="3.5"
                        fill="#064E3B"
                        stroke="#FDE68A"
                        strokeWidth="1.8"
                      />
                      <circle cx="18" cy="18" r="6.2" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="1.3" />
                      <path
                        d="M15.6 15.2h4.8M15.6 17.5h4.8M16.6 15.2c1.4 0 2.3.7 2.3 1.9 0 1.1-.8 1.9-2.2 1.9h-.9l3 3.4"
                        stroke="#064E3B"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="7.5" cy="18" r="1.4" fill="#A7F3D0" />
                      <circle cx="28.5" cy="18" r="1.4" fill="#A7F3D0" />
                    </svg>
                    <span className="absolute -right-1.5 -top-1.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[9px] font-black tracking-tight text-white shadow ring-2 ring-surface">
                      UPI
                    </span>
                  </motion.div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xl font-black tracking-tight text-profit">₹100</span>
                      <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-400 ring-1 ring-amber-400/35">
                        Instant Payout
                      </span>
                    </div>
                    <p className="mt-0.5 text-[13px] leading-snug text-foreground font-medium">
                      Publish your today&apos;s profit or loss and get{" "}
                      <strong className="text-profit font-extrabold">₹100 directly to your UPI account</strong>.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface-alt/70 p-3.5 space-y-2 text-[12.5px] text-ink-soft">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 font-bold text-brand">1.</span>
                  <span>
                    Connect your <strong className="text-foreground">Upstox, Angel One, or Dhan</strong>{" "}
                    account via official read-only OAuth.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 font-bold text-brand">2.</span>
                  <span>
                    Sync &amp; publish today&apos;s <strong className="text-foreground">verified realised P&amp;L</strong>{" "}
                    (profit or loss both qualify).
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 font-bold text-brand">3.</span>
                  <span>
                    Add your verified <strong className="text-foreground">UPI ID</strong> in Settings to receive ₹100
                    (one reward per unique broker &amp; UPI account).
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                {onPublishClick ? (
                  <button
                    type="button"
                    onClick={() => {
                      dismiss();
                      onPublishClick();
                    }}
                    className="flex-1 rounded-xl bg-brand px-4 py-2.5 text-[13.5px] font-bold text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition cursor-pointer"
                  >
                    Publish Today&apos;s P&amp;L &amp; Claim ₹100 →
                  </button>
                ) : (
                  <Link
                    href="/publish"
                    onClick={dismiss}
                    className="flex-1 rounded-xl bg-brand px-4 py-2.5 text-center text-[13.5px] font-bold text-white shadow-sm hover:opacity-95 transition"
                  >
                    Publish Today&apos;s P&amp;L &amp; Claim ₹100 →
                  </Link>
                )}
                <button
                  type="button"
                  onClick={dismiss}
                  className="rounded-xl border border-line bg-surface-alt px-4 py-2.5 text-[13px] font-semibold text-ink-soft hover:text-foreground transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
