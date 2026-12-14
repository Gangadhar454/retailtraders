"use client";

import { useEffect, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { registerWebPushToken } from "@/lib/webPush";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "netpnl_install_banner_dismissed_at";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export function InstallAppBanner() {
  const { isAuthenticated } = useAuth();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(
    "unsupported",
  );
  const [pushError, setPushError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Hide completely inside the native Android APK
    const isNativeAndroid = Boolean(
      (window as unknown as { NetPnLAndroid?: unknown }).NetPnLAndroid,
    );
    if (isNativeAndroid) return;

    // Register Service Worker for PWA & push notifications
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);

    const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY) || "0");
    const recentlyDismissed = dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_MS;

    const ua = window.navigator.userAgent || "";
    const isIos =
      /iPhone|iPad|iPod/i.test(ua) &&
      !/CriOS|FxiOS|EdgiOS/i.test(ua);

    const perm: NotificationPermission | "unsupported" =
      typeof Notification !== "undefined"
        ? Notification.permission
        : "unsupported";

    const t = setTimeout(() => {
      setIsStandalone(standalone);
      setNotifPerm(perm);
      setShowIosGuide(isIos && !standalone);
      if (!recentlyDismissed || (standalone && perm === "default")) {
        setHidden(false);
      }
    }, 0);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!recentlyDismissed || (standalone && perm === "default")) {
        setHidden(false);
      }
    };

    const handleInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      clearTimeout(t);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  // Automatically sync web push token once signed in and notifications are granted
  useEffect(() => {
    if (!isAuthenticated || notifPerm !== "granted") return;
    void registerWebPushToken().then((res) => {
      if (res.error) setPushError(res.error);
      else setPushError(null);
    });
  }, [isAuthenticated, notifPerm]);

  if (hidden) return null;

  const canInstall = Boolean(deferredPrompt) && !isStandalone;
  const canEnableNotif = notifPerm === "default";

  if (!canInstall && !showIosGuide && !canEnableNotif && !pushError) {
    return null;
  }

  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setDeferredPrompt(null);
      setIsStandalone(true);
    }
  };

  const handleEnableNotifications = async () => {
    if (typeof Notification === "undefined") return;
    setPushError(null);
    const res = await Notification.requestPermission();
    setNotifPerm(res);
    if (res === "granted") {
      const reg = await registerWebPushToken(true);
      if (reg.error) {
        setPushError(reg.error);
        setHidden(false);
      }
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-brand/25 bg-brand-soft/60 px-3.5 py-2.5 shadow-xs">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/icons/icon-192.png"
        alt="Retail traders"
        className="h-9 w-9 shrink-0 rounded-xl shadow-xs"
      />
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-bold text-foreground">
          {canInstall
            ? "Add Retail traders to Home Screen"
            : showIosGuide
              ? "Add to Home Screen for Alerts"
              : "Turn on Notifications"}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-ink-soft">
          {pushError
            ? pushError
            : canInstall
              ? "Open like an app & get instant chat alerts."
              : showIosGuide
                ? "Tap Share (↑) then \"Add to Home Screen\"."
                : "Get notified when traders message or follow you."}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {canInstall ? (
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="rounded-xl bg-brand px-3 py-1.5 text-[11.5px] font-semibold text-white active:scale-95 transition"
          >
            Add
          </button>
        ) : !showIosGuide && canEnableNotif ? (
          <button
            type="button"
            onClick={() => void handleEnableNotifications()}
            className="rounded-xl bg-brand px-3 py-1.5 text-[11.5px] font-semibold text-white active:scale-95 transition"
          >
            Allow
          </button>
        ) : null}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="grid h-6 w-6 place-items-center rounded-full text-[14px] font-bold text-muted hover:bg-surface-alt"
        >
          ×
        </button>
      </div>
    </div>
  );
}
