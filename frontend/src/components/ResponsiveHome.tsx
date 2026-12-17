"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useSyncExternalStore } from "react";

const MobileAppShell = dynamic(
  () => import("@/components/MobileAppShell").then((m) => m.MobileAppShell),
  { ssr: false },
);

const Dashboard = dynamic(
  () => import("@/components/Dashboard").then((m) => m.Dashboard),
  { ssr: false },
);

function subscribeMedia(callback: () => void) {
  const mq = window.matchMedia("(max-width: 1023px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getIsMobileSnapshot(): boolean | null {
  return window.matchMedia("(max-width: 1023px)").matches;
}

function getServerSnapshot(): boolean | null {
  return null;
}

export function ResponsiveHome({ serverFallback }: { serverFallback?: ReactNode }) {
  const isMobile = useSyncExternalStore(
    subscribeMedia,
    getIsMobileSnapshot,
    getServerSnapshot,
  );

  if (isMobile === null) {
    return (
      serverFallback ?? (
        <div className="min-h-[100dvh] bg-canvas">
          <div className="h-14 bg-[#0B1F44]" />
        </div>
      )
    );
  }

  return isMobile ? <MobileAppShell /> : <Dashboard />;
}
