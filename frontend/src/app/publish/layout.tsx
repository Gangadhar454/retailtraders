import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Publish Verified P&L",
  robots: { index: false, follow: false },
};

export default function PublishLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
