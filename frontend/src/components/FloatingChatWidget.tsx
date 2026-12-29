"use client";

import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { MessagesPanel } from "@/components/MessagesPanel";
import { messagesApi } from "@/lib/api";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

export function FloatingChatWidget() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const [activeChatUsername, setActiveChatUsername] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const isHiddenRoute =
    pathname === "/" || Boolean(pathname?.startsWith("/community"));

  const refreshUnread = useCallback(async () => {
    if (!isAuthenticated || isHiddenRoute) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await messagesApi.unreadCount();
      setUnreadCount(res.unread_count ?? 0);
    } catch {
      // Ignore transient network errors
    }
  }, [isAuthenticated, isHiddenRoute]);

  useEffect(() => {
    void refreshUnread();
    if (!isAuthenticated || isHiddenRoute) return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshUnread();
    }, 20_000);
    return () => clearInterval(id);
  }, [isAuthenticated, isHiddenRoute, refreshUnread]);

  const handleWsEvent = useCallback(
    (data: ChatWsEvent) => {
      if (data.type === "new_message" || data.type === "messages_read") {
        void refreshUnread();
      }
    },
    [refreshUnread],
  );

  useChatSocket({
    enabled: isAuthenticated && !isHiddenRoute,
    onEvent: handleWsEvent,
    onResync: refreshUnread,
  });

  if (isHiddenRoute) return null;

  return (
    <div className="hidden lg:block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Open Messages"
        className="fixed bottom-5 right-5 z-40 grid h-13 w-13 place-items-center rounded-full bg-brand text-white shadow-lg shadow-blue-950/30 transition-transform hover:scale-105 hover:bg-brand-dark cursor-pointer"
      >
        {open ? (
          <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
            <path
              d="M18 6L6 18M6 6l12 12"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
            <path
              d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {isAuthenticated && unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-surface">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-20 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm shadow-2xl"
          >
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat drawer"
                className="absolute -right-2.5 -top-2.5 z-20 grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-muted shadow-md hover:text-foreground cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                  <path
                    d="M18 6L6 18M6 6l12 12"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <MessagesPanel
                activeChatUsername={activeChatUsername}
                onSelectChat={(u) => setActiveChatUsername(u)}
                onThreadChange={() => void refreshUnread()}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
