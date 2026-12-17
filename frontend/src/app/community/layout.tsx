import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Indian Retail Trader Communities & Live Chat",
  description:
    "Join transparent Indian retail trading communities with publicly verified group track records and live setup discussions.",
  alternates: { canonical: "/community" },
};

export default function CommunityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
