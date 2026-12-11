"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getChatWebSocketUrl } from "@/lib/api";

export type ChatConnectionState =
  | "connected"
  | "connecting"
  | "reconnecting"
  | "offline";

export interface ChatWsEvent {
  type: string;
  conversation_id?: string;
  reader_id?: string;
  user_id?: string;
  message?: unknown;
  [key: string]: unknown;
}

interface UseChatSocketOptions {
  enabled: boolean;
  onEvent: (event: ChatWsEvent) => void;
  onResync: () => void;
}

const HEARTBEAT_INTERVAL_MS = 20_000;
const PONG_TIMEOUT_MS = 8_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 15_000;

/**
 * Resilient WebSocket connection for mobile & flaky networks.
 * Handles exponential backoff reconnects, ping/pong dead-socket detection,
 * and automatic resync on reconnect, online, focus, and visibility restore.
 */
export function useChatSocket({
  enabled,
  onEvent,
  onResync,
}: UseChatSocketOptions) {
  const [connectionState, setConnectionState] = useState<ChatConnectionState>(
    typeof navigator !== "undefined" && !navigator.onLine
      ? "offline"
      : "connecting",
  );

  const onEventRef = useRef(onEvent);
  const onResyncRef = useRef(onResync);
  useEffect(() => {
    onEventRef.current = onEvent;
    onResyncRef.current = onResync;
  }, [onEvent, onResync]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pongTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);
  const unmountedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (pongTimerRef.current) {
      clearTimeout(pongTimerRef.current);
      pongTimerRef.current = null;
    }
  }, []);

  const sendEvent = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    if (!enabled) {
      clearTimers();
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    function scheduleReconnect() {
      if (unmountedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConnectionState("offline");
        return;
      }
      if (reconnectTimerRef.current) return;
      const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attemptRef.current);
      const jitter = Math.floor(Math.random() * 400);
      attemptRef.current = Math.min(attemptRef.current + 1, 6);
      setConnectionState(hasConnectedOnceRef.current ? "reconnecting" : "connecting");
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        connect();
      }, exp + jitter);
    }

    function connect() {
      if (unmountedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConnectionState("offline");
        return;
      }
      const existing = wsRef.current;
      if (
        existing &&
        (existing.readyState === WebSocket.OPEN ||
          existing.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      const wsUrl = getChatWebSocketUrl();
      if (!wsUrl) return;

      setConnectionState(hasConnectedOnceRef.current ? "reconnecting" : "connecting");
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current || wsRef.current !== ws) {
          ws.close();
          return;
        }
        const isReconnect = hasConnectedOnceRef.current;
        hasConnectedOnceRef.current = true;
        attemptRef.current = 0;
        setConnectionState("connected");

        // Start heartbeat ping/pong to catch silent mobile half-open sockets
        if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: "ping" }));
            if (pongTimerRef.current) clearTimeout(pongTimerRef.current);
            pongTimerRef.current = setTimeout(() => {
              // No pong within timeout: force close so onclose triggers reconnect
              try {
                ws.close();
              } catch {
                // Ignore
              }
            }, PONG_TIMEOUT_MS);
          } catch {
            try {
              ws.close();
            } catch {
              // Ignore
            }
          }
        }, HEARTBEAT_INTERVAL_MS);

        if (isReconnect) {
          onResyncRef.current();
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as ChatWsEvent;
          if (data.type === "pong") {
            if (pongTimerRef.current) {
              clearTimeout(pongTimerRef.current);
              pongTimerRef.current = null;
            }
            return;
          }
          onEventRef.current(data);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        // onclose always follows onerror in browsers
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (heartbeatTimerRef.current) {
          clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        if (pongTimerRef.current) {
          clearTimeout(pongTimerRef.current);
          pongTimerRef.current = null;
        }
        scheduleReconnect();
      };
    }

    function forceReconnectAndSync() {
      if (unmountedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConnectionState("offline");
        return;
      }
      attemptRef.current = 0;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connect();
      }
      onResyncRef.current();
    }

    function pauseSocket() {
      clearTimers();
      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
      setConnectionState("offline");
    }

    function handleOffline() {
      setConnectionState("offline");
      clearTimers();
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        pauseSocket();
      } else {
        forceReconnectAndSync();
      }
    }

    if (typeof document === "undefined" || !document.hidden) {
      connect();
    }
    window.addEventListener("online", forceReconnectAndSync);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", forceReconnectAndSync);
    window.addEventListener("netpnl-app-pause", pauseSocket);
    window.addEventListener("netpnl-app-resume", forceReconnectAndSync);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unmountedRef.current = true;
      clearTimers();
      window.removeEventListener("online", forceReconnectAndSync);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", forceReconnectAndSync);
      window.removeEventListener("netpnl-app-pause", pauseSocket);
      window.removeEventListener("netpnl-app-resume", forceReconnectAndSync);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [enabled, clearTimers]);

  return { connectionState, sendEvent };
}
