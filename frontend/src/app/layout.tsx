import type { Metadata, Viewport } from "next";
import { Inter, Roboto_Mono } from "next/font/google";

import { AuthProvider } from "@/components/AuthProvider";
import { Footer } from "@/components/Footer";
import { FooterGate } from "@/components/FooterGate";
import { Nav } from "@/components/Nav";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#0B1F44",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://retailtraders.in"),
  alternates: {
    canonical: "./",
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "Retail traders",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  title: {
    default: "Retail traders (NetPnL) — Indian Retail Traders Verified P&L & Sentiment",
    template: "%s · Retail traders (NetPnL)",
  },
  description:
    "How much did Indian retail traders gain or lose today? Track 100% broker-verified daily, monthly & yearly P&L from Upstox, Angel One, and Dhan.",
  keywords: [
    "Indian retail traders",
    "how much retail traders lost",
    "retail traders profit and loss India",
    "verified P&L India",
    "Upstox verified P&L",
    "Angel One verified P&L",
    "Dhan verified P&L",
    "retail trader sentiment India",
    "trader leaderboard India",
    "NetPnL",
  ],
  openGraph: {
    url: "https://retailtraders.in",
    siteName: "Retail traders (NetPnL)",
    title: "Retail traders — Did Indian Retail Traders Gain or Lose Today?",
    description:
      "100% broker-verified daily, monthly & yearly P&L, live trader leaderboard, and real-time community chat for Indian retail traders.",
    type: "website",
    images: [
      {
        url: "https://retailtraders.in/og-image.png",
        width: 1200,
        height: 630,
        alt: "Retail traders (NetPnL) — Broker-Verified Daily P&L & India Retail Sentiment",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Retail traders — Did Indian Retail Traders Gain or Lose Today?",
    description:
      "100% broker-verified daily P&L, live retail sentiment, and real-time trader chat for Indian retail traders.",
    images: ["https://retailtraders.in/og-image.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${robotoMono.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
  try {
    var saved = localStorage.getItem('netpnl_theme');
    var isDark = saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();`,
          }}
        />
      </head>
      <body className="flex min-h-full flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  name: "Retail traders (NetPnL)",
                  url: "https://retailtraders.in",
                  logo: "https://retailtraders.in/icons/icon-512.png",
                },
                {
                  "@type": "WebSite",
                  name: "Retail traders (NetPnL)",
                  url: "https://retailtraders.in",
                  potentialAction: {
                    "@type": "SearchAction",
                    target: "https://retailtraders.in/u/{search_term_string}",
                    "query-input": "required name=search_term_string",
                  },
                },
              ],
            }),
          }}
        />
        <AuthProvider>
          <Nav />
          <main className="flex-1">{children}</main>
          <FooterGate>
            <Footer />
          </FooterGate>
        </AuthProvider>
      </body>
    </html>
  );
}
