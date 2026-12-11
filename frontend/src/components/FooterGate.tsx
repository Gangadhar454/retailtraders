"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function FooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/app")) {
    return null;
  }
  return <>{children}</>;
}
