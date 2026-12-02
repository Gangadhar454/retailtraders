"use client";

import { useEffect, useState } from "react";

import { messagesApi, socialApi } from "@/lib/api";
import { avatarInk, avatarTint, initials } from "@/lib/format";
import type { ConversationPreview, PublicUser } from "@/lib/types";

interface GroupCreateModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (group: ConversationPreview) => void;
}

export function GroupCreateModal({
  open,
  onClose,
  onCreated,
}: GroupCreateModalProps) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicUser[]>([]);
  const [selected, setSelected] = useState<PublicUser[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await socialApi.search(q, 8);
        if (!cancelled) setResults(res.traders);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  function toggleMember(u: PublicUser) {
    setSelected((prev) =>
      prev.some((x) => x.user_id === u.user_id)
        ? prev.filter((x) => x.user_id !== u.user_id)
        : [...prev, u],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError("Group name must be at least 2 characters.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const group = await messagesApi.createGroup(
        trimmed,
        selected.map((u) => u.username),
      );
      setName("");
      setQuery("");
      setSelected([]);
      onCreated(group);
      onClose();
    } catch {
      setError("Could not create group. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-5 py-3.5 text-white">
          <h3 className="text-[15px] font-bold">New Trading Group</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4 p-5">
          <div>
            <label className="block text-[12px] font-semibold text-foreground">
              Group Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Nifty Scalpers, BankNifty Levels"
              maxLength={80}
              required
              className="mt-1 w-full rounded-xl border border-line bg-surface-alt px-3.5 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-foreground">
              Add Traders
            </label>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                const v = e.target.value;
                setQuery(v);
                if (v.trim().length < 2) setResults([]);
              }}
              placeholder="Search by name or @username..."
              className="mt-1 w-full rounded-xl border border-line bg-surface-alt px-3.5 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
            />
          </div>

          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((u) => (
                <button
                  key={u.user_id}
                  type="button"
                  onClick={() => toggleMember(u)}
                  className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-[11.5px] font-semibold text-brand cursor-pointer"
                >
                  {u.display_name} &times;
                </button>
              ))}
            </div>
          )}

          {results.length > 0 && (
            <div className="max-h-40 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {results.map((u) => {
                const picked = selected.some((x) => x.user_id === u.user_id);
                return (
                  <button
                    key={u.user_id}
                    type="button"
                    onClick={() => toggleMember(u)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-surface-alt cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-bold"
                        style={{
                          background: avatarTint(u.avatar_seed || u.username),
                          color: avatarInk(u.avatar_seed || u.username),
                        }}
                      >
                        {initials(u.display_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-foreground">
                          {u.display_name}
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-muted">
                          @{u.username}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold ${
                        picked ? "text-profit" : "text-brand"
                      }`}
                    >
                      {picked ? "Added" : "+ Add"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {error && <p className="text-[12px] font-medium text-loss">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-base btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || name.trim().length < 2}
              className="btn-base btn-primary"
            >
              {creating ? "Creating..." : "Create Group"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
