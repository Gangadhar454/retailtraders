"use client";

import { getAccessToken, socialApi } from "@/lib/api";

const FIREBASE_CONFIG = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??
    "AIzaSyD3tmZpAFCE0Qxcc8ixj2hjnBUbY0thYLU",
  authDomain: "netpnl-90af7.firebaseapp.com",
  projectId: "netpnl-90af7",
  storageBucket: "netpnl-90af7.firebasestorage.app",
  messagingSenderId: "522537462632",
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ??
    "1:522537462632:android:1ac0ad9e4f47fb1ee504dd",
};

const VAPID_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ??
  "BITCf4FKoCyhAJj5syfOxuES0Lcl9mIt9w4ECSVGLA5FrVSztlO67OBUNyhGT9WRlZqO3PW3e5fheokDhnsL7rs";

const TOKEN_CACHE_KEY = "netpnl_web_fcm_token";

export async function registerWebPushToken(
  force = false,
): Promise<{ token: string | null; error?: string }> {
  if (typeof window === "undefined") return { token: null };
  if ((window as unknown as { NetPnLAndroid?: unknown }).NetPnLAndroid) {
    return { token: null };
  }
  if (!("serviceWorker" in navigator)) {
    return { token: null, error: "Service Worker not supported in this browser." };
  }
  if (typeof Notification === "undefined") {
    return {
      token: null,
      error: "Add to Home Screen first on iPhone, then open from the icon to allow alerts.",
    };
  }
  if (Notification.permission !== "granted") {
    return { token: null, error: "Notification permission not granted." };
  }
  if (!getAccessToken()) {
    return { token: null, error: "Please sign in first to enable notifications." };
  }

  try {
    const [{ getApp, getApps, initializeApp }, { getMessaging, getToken, isSupported }] =
      await Promise.all([
        import("firebase/app"),
        import("firebase/messaging"),
      ]);

    const supported = await isSupported();
    if (!supported) {
      return {
        token: null,
        error: "Web Push is not supported in this browser context.",
      };
    }

    const app = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
    const swReg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swReg,
    });
    if (!token) {
      return { token: null, error: "Could not obtain push token." };
    }

    const cached = window.localStorage.getItem(TOKEN_CACHE_KEY);
    if (force || cached !== token) {
      await socialApi.registerDeviceToken(token, "web");
      window.localStorage.setItem(TOKEN_CACHE_KEY, token);
    }
    return { token };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to enable push.";
    return { token: null, error: msg };
  }
}
