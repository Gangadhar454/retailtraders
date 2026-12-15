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
    default: "NetPnL — India's Retail Trader Community & Daily P&L",
    template: "%s · NetPnL",
  },
  description:
    "Did retail traders gain or lose today? A community space where Indian retail traders gather, share their daily trading P&L, and see how retail India traded today.",
  keywords: [
    "retail traders",
    "trading community",
    "India",
    "daily P&L",
    "retail sentiment",
    "trader leaderboard",
    "Upstox",
    "Zerodha",
    "Angel One",
  ],
  openGraph: {
    url: "https://retailtraders.in",
    siteName: "NetPnL",
    title: "NetPnL — Did Retail Traders Gain or Lose Today?",
    description:
      "Broker-verified daily P&L, live trader leaderboard, and real-time community chat for Indian retail traders.",
    type: "website",
    images: [
      {
        url: "https://retailtraders.in/og-image.png",
        width: 1200,
        height: 630,
        alt: "NetPnL — India's Retail Trader Community, Broker-Verified Daily P&L & Live Sentiment",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "NetPnL — Did Retail Traders Gain or Lose Today?",
    description:
      "Broker-verified daily P&L, live retail sentiment, and real-time trader chat for Indian retail traders.",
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
