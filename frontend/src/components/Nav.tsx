"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { useAuth } from "@/components/AuthProvider";
import { EditProfileModal } from "@/components/EditProfileModal";
import { HowItWorksModal } from "@/components/HowItWorksModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { socialApi } from "@/lib/api";
import { avatarInk, avatarTint, initials } from "@/lib/format";

interface SearchTraderResult {
  user_id: string;
  username: string;
  display_name: string;
  bio: string | null;
  avatar_seed: string;
  is_verified_publisher: boolean;
}

interface SearchPostResult {
  record_id: string;
  username: string;
  display_name: string;
  net_pnl: number;
  notes: string | null;
  date: string;
}

interface NotificationItem {
  notification_id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  is_read: boolean;
  created_at: string;
}

const LINKS = [
  { href: "/", label: "Dashboard", icon: "home" },
  { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
  { href: "/indian-retail-traders", label: "Reports", icon: "chart" },
  { href: "/publish", label: "Publish P&L", icon: "upload" },
  { href: "/community", label: "Community", icon: "users" },
] as const;

function NavIcon({ type }: { type: (typeof LINKS)[number]["icon"] }) {
  switch (type) {
    case "home":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
          <path d="M12 3L3 10.5V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.5L12 3z" />
        </svg>
      );
    case "trophy":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
          <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" />
        </svg>
      );
    case "upload":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
          <path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
        </svg>
      );
    case "users":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
          <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
        </svg>
      );
    case "chart":
      return (
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 shrink-0">
          <path
            d="M4 19V9m6 10V5m6 14v-7m4 7H3"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<{
    traders: SearchTraderResult[];
    posts: SearchPostResult[];
  }>({ traders: [], posts: [] });

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const userMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  // Close dropdowns on outside click / Escape
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setUserMenuOpen(false);
        setSearchOpen(false);
        setNotifOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Debounced global search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await socialApi.search(q, 5);
        if (!cancelled) {
          setSearchResults({
            traders: data.traders ?? [],
            posts: data.posts ?? [],
          });
        }
      } catch {
        if (!cancelled) setSearchResults({ traders: [], posts: [] });
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Poll notifications when authenticated
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    async function loadNotifs() {
      try {
        const data = await socialApi.notifications(10);
        if (!cancelled) {
          setNotifications(data.items ?? []);
          setUnreadCount(data.unread_count ?? 0);
        }
      } catch {
        // Silently ignore if notifications endpoint is not yet ready
      }
    }
    void loadNotifs();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadNotifs();
    }, 20_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isAuthenticated]);

  const visibleNotifications = isAuthenticated ? notifications : [];
  const visibleUnreadCount = isAuthenticated ? unreadCount : 0;

  async function markAllNotificationsRead() {
    try {
      await socialApi.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  }

  const isNativeAndroid =
    typeof window !== "undefined" &&
    Boolean((window as unknown as { NetPnLAndroid?: unknown }).NetPnLAndroid);

  if (typeof window !== "undefined" && !isNativeAndroid) {
    try {
      window.sessionStorage.removeItem("netpnl_mobile_app");
    } catch {
      // Ignore storage errors
    }
  }

  if (pathname?.startsWith("/app")) {
    return null;
  }

  if (isNativeAndroid) {
    return (
      <header className="sticky top-0 z-50 bg-[#0B1F44] pt-[max(0.45rem,env(safe-area-inset-top))] text-white shadow-sm">
        <div className="flex h-13 items-center justify-between px-4">
          <Link
            href="/app"
            className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white active:scale-95 transition"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4">
              <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back to Retail traders
          </Link>
          <span className="text-[13px] font-bold text-blue-200">Retail traders</span>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`sticky top-0 z-50 border-b border-white/10 bg-gradient-to-r from-[#0B1F44] via-[#102957] to-[#13316C] text-white shadow-md ${
        pathname === "/" ? "hidden lg:block" : ""
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-4 px-4 sm:px-6">
        {/* Brand Logo */}
        <Link href="/" className="group flex shrink-0 items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#1D63ED] shadow-inner shadow-white/20 transition-transform group-hover:scale-105">
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-white">
              <path
                d="M4 20h16M6 16v-3m4 3v-5m4 5v-7m4 7V7"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <path
                d="M5 10l5-4 4 2.5L19 4"
                stroke="#34D399"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="leading-tight">
            <span className="block text-[17px] font-bold tracking-tight text-white">
              Net<span className="text-[#60A5FA]">PnL</span>
            </span>
            <span className="hidden text-[10px] font-medium tracking-wide text-blue-200/80 sm:block">
              Trade. Share. Grow.
            </span>
          </div>
        </Link>

        {/* Primary Nav Links */}
        <nav className="hidden items-center gap-1.5 lg:flex ml-2">
          {LINKS.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-semibold transition-all ${
                  active
                    ? "bg-[#1D63ED] text-white shadow-sm shadow-blue-950/40"
                    : "text-blue-100/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                <NavIcon type={link.icon} />
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Global Search */}
        <div
          ref={searchRef}
          className="relative ml-auto hidden w-64 xl:w-72 md:block"
        >
          <div className="flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[13px] text-white backdrop-blur-sm transition-colors focus-within:border-blue-400/70 focus-within:bg-white/15">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="mr-2 h-4 w-4 shrink-0 text-blue-200/75"
            >
              <circle
                cx="11"
                cy="11"
                r="7"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M20 20l-3.5-3.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                setSearchOpen(true);
                if (val.trim().length < 2) {
                  setSearchResults({ traders: [], posts: [] });
                  setSearchLoading(false);
                } else {
                  setSearchLoading(true);
                }
              }}
              placeholder="Search traders, strategies..."
              className="w-full bg-transparent text-[12.5px] text-white placeholder:text-blue-200/65 focus:outline-none"
              aria-label="Search traders and strategies"
            />
          </div>

          <AnimatePresence>
            {searchOpen && searchQuery.trim().length >= 2 && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-line-strong bg-surface p-2 text-foreground shadow-xl z-50"
              >
                {searchLoading ? (
                  <p className="px-3 py-4 text-center text-[12px] text-muted">
                    Searching...
                  </p>
                ) : searchResults.traders.length === 0 &&
                  searchResults.posts.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-muted">
                    No matching traders or strategies found.
                  </p>
                ) : (
                  <div className="max-h-80 overflow-y-auto space-y-2">
                    {searchResults.traders.length > 0 && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                          Traders
                        </p>
                        {searchResults.traders.map((t) => (
                          <button
                            key={t.user_id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              router.push(`/u/${t.username}`);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-alt transition-colors cursor-pointer"
                          >
                            <span
                              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-bold"
                              style={{
                                background: avatarTint(
                                  t.avatar_seed || t.username,
                                ),
                                color: avatarInk(t.avatar_seed || t.username),
                              }}
                            >
                              {initials(t.display_name)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] font-semibold text-foreground">
                                {t.display_name}
                              </p>
                              <p className="truncate font-mono text-[11px] text-muted">
                                @{t.username}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.posts.length > 0 && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                          Strategies &amp; P&amp;Ls
                        </p>
                        {searchResults.posts.map((p) => (
                          <button
                            key={p.record_id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              router.push(`/u/${p.username}`);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-alt transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-foreground">
                                {p.notes || "Published P&L"}
                              </p>
                              <p className="text-[11px] text-muted">
                                {p.display_name} &middot; {p.date}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Actions */}
        <div className="ml-auto flex items-center gap-2 md:ml-0">
          {/* Notifications Bell */}
          {isAuthenticated && (
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                className="relative grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/10 text-blue-100 transition-colors hover:bg-white/20 hover:text-white cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path
                    d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9zm-4.27 13a2 2 0 0 1-3.46 0"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {visibleUnreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow">
                    {visibleUnreadCount > 9 ? "9+" : visibleUnreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-line-strong bg-surface p-2 text-foreground shadow-xl z-50"
                  >
                    <div className="flex items-center justify-between border-b border-line px-2.5 py-2">
                      <span className="text-[12.5px] font-bold text-foreground">
                        Notifications
                      </span>
                      {visibleUnreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto py-1">
                      {visibleNotifications.length === 0 ? (
                        <p className="px-3 py-6 text-center text-[12px] text-muted">
                          You&apos;re all caught up!
                        </p>
                      ) : (
                        visibleNotifications.map((n) => (
                          <button
                            key={n.notification_id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              if (n.href) router.push(n.href);
                            }}
                            className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-alt cursor-pointer ${
                              !n.is_read ? "bg-brand-soft/40" : ""
                            }`}
                          >
                            <span className="text-[12px] font-semibold text-foreground">
                              {n.title}
                            </span>
                            <span className="text-[11.5px] text-ink-soft line-clamp-2">
                              {n.body}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Theme toggle */}
          <ThemeToggle />

          {/* Help / How it works button */}
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            title="Help & User Manual"
            aria-label="Help & User Manual"
            className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/10 text-[12px] font-bold text-blue-100 transition-all hover:bg-white/20 hover:text-white cursor-pointer select-none"
          >
            ?
          </button>

          {loading ? (
            <div className="h-8 w-24 animate-pulse rounded-full bg-white/15" />
          ) : isAuthenticated && user ? (
            <div ref={userMenuRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-label={`${user.display_name} account menu`}
                title={user.display_name}
                className="flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-0.5 pr-1.5 transition-all hover:bg-white/20 cursor-pointer select-none"
                aria-expanded={userMenuOpen}
                aria-haspopup="true"
              >
                {user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatar_url}
                    alt={user.display_name}
                    className="h-7 w-7 rounded-full object-cover shadow-2xs"
                  />
                ) : (
                  <span
                    className="grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold shadow-2xs"
                    style={{
                      background: avatarTint(user.avatar_seed || user.username),
                      color: avatarInk(user.avatar_seed || user.username),
                    }}
                  >
                    {initials(user.display_name)}
                  </span>
                )}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className={`h-3.5 w-3.5 text-blue-200 transition-transform duration-150 ${
                    userMenuOpen ? "rotate-180" : ""
                  }`}
                >
                  <path
                    d="M6 9l6 6 6-6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-line-strong bg-surface p-1.5 text-foreground shadow-xl backdrop-blur-md z-50"
                  >
                    <div className="border-b border-line/60 px-3 py-2">
                      <p className="truncate text-[13px] font-semibold text-foreground">
                        {user.display_name}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted">
                        @{user.username}
                      </p>
                    </div>

                    <div className="py-1">
                      <Link
                        href={`/u/${user.username}`}
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          className="h-4 w-4 stroke-current text-muted"
                        >
                          <path
                            d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <circle
                            cx="12"
                            cy="7"
                            r="4"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        View Profile
                      </Link>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setEditProfileOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors cursor-pointer select-none"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          className="h-4 w-4 stroke-current text-muted"
                        >
                          <path
                            d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        Edit Profile
                      </button>

                      <Link
                        href="/settings"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          className="h-4 w-4 stroke-current text-muted"
                        >
                          <circle cx="12" cy="12" r="3" strokeWidth="2" />
                          <path
                            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
                            strokeWidth="2"
                          />
                        </svg>
                        Account Settings
                      </Link>
                    </div>

                    <div className="border-t border-line/60 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          void logout();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-loss hover:bg-loss-soft transition-colors cursor-pointer select-none"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          className="h-4 w-4 stroke-current"
                        >
                          <path
                            d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <polyline
                            points="16 17 21 12 16 7"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <line
                            x1="21"
                            y1="12"
                            x2="9"
                            y2="12"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        Sign out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-blue-100 hover:bg-white/10 hover:text-white transition-colors"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-lg bg-[#1D63ED] px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-sm hover:bg-[#154EC4] transition-colors"
              >
                Join free
              </Link>
            </div>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
            className="grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/10 text-white lg:hidden cursor-pointer select-none"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.nav
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-white/10 bg-[#0B1F44] lg:hidden"
          >
            <div className="flex flex-col gap-1 px-4 py-3">
              {LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${
                    isActive(link.href)
                      ? "bg-[#1D63ED] text-white"
                      : "text-blue-100/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <NavIcon type={link.icon} />
                  {link.label}
                </Link>
              ))}

              {isAuthenticated && user && (
                <div className="mt-2 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-2.5 px-3 py-2">
                    {user.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.avatar_url}
                        alt={user.display_name}
                        className="h-8 w-8 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-bold"
                        style={{
                          background: avatarTint(
                            user.avatar_seed || user.username,
                          ),
                          color: avatarInk(user.avatar_seed || user.username),
                        }}
                      >
                        {initials(user.display_name)}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-white">
                        {user.display_name}
                      </p>
                      <p className="truncate font-mono text-[11px] text-blue-200/75">
                        @{user.username}
                      </p>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-col gap-1">
                    <Link
                      href={`/u/${user.username}`}
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg px-3 py-2 text-[13px] font-medium text-blue-100 hover:bg-white/10"
                    >
                      View Profile
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        setEditProfileOpen(true);
                      }}
                      className="rounded-lg px-3 py-2 text-left text-[13px] font-medium text-blue-100 hover:bg-white/10 cursor-pointer"
                    >
                      Edit Profile
                    </button>
                    <Link
                      href="/settings"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg px-3 py-2 text-[13px] font-medium text-blue-100 hover:bg-white/10"
                    >
                      Account Settings
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        void logout();
                      }}
                      className="rounded-lg px-3 py-2 text-left text-[13px] font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              )}

              {!isAuthenticated && (
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="mt-2 rounded-lg bg-[#1D63ED] px-3 py-2 text-center text-[13px] font-semibold text-white"
                >
                  Join free
                </Link>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>

      <HowItWorksModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <EditProfileModal
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 px-1 py-1.5 backdrop-blur-md lg:hidden"
      >
        <Link
          href="/"
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-semibold ${
            isActive("/") ? "text-brand" : "text-muted hover:text-foreground"
          }`}
        >
          <NavIcon type="home" />
          <span>Feed</span>
        </Link>
        <Link
          href="/indian-retail-traders"
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-semibold ${
            isActive("/indian-retail-traders")
              ? "text-brand"
              : "text-muted hover:text-foreground"
          }`}
        >
          <NavIcon type="chart" />
          <span>Reports</span>
        </Link>
        <Link
          href="/leaderboard"
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-semibold ${
            isActive("/leaderboard")
              ? "text-brand"
              : "text-muted hover:text-foreground"
          }`}
        >
          <NavIcon type="trophy" />
          <span>Leaders</span>
        </Link>
        <Link
          href="/community"
          className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-semibold ${
            isActive("/community")
              ? "text-brand"
              : "text-muted hover:text-foreground"
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
            <path
              d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Chat</span>
        </Link>
        {isAuthenticated ? (
          <Link
            href="/publish"
            className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-semibold ${
              isActive("/publish")
                ? "text-brand"
                : "text-muted hover:text-foreground"
            }`}
          >
            <NavIcon type="upload" />
            <span>Publish</span>
          </Link>
        ) : (
          <Link
            href="/login"
            className="flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10.5px] font-bold text-brand"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Sign in</span>
          </Link>
        )}
      </nav>
    </header>
  );
}
