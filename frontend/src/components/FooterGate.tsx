"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useSyncExternalStore } from "react";

function subscribeNoop() {
  return () => {};
}

function getIsMobileApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.sessionStorage.getItem("netpnl_mobile_app") === "1" ||
    Boolean((window as unknown as { NetPnLAndroid?: unknown }).NetPnLAndroid)
  );
}

export function FooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const inMobileApp = useSyncExternalStore(
    subscribeNoop,
    getIsMobileApp,
    () => false,
  );
  if (pathname?.startsWith("/app") || inMobileApp) {
    return null;
  }
  if (pathname === "/") {
    return <div className="hidden lg:block">{children}</div>;
  }
  return <>{children}</>;
}
