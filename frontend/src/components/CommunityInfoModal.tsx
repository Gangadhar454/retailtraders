"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import {
  PnlStatsSummaryCard,
  VerifiedCumulativePnlPill,
} from "@/components/PnlStatsDisplay";
import { UserAvatar } from "@/components/UserAvatar";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { communitiesApi } from "@/lib/api";
import type { CommunityDetail, CommunityMember } from "@/lib/types";

interface CommunityInfoModalProps {
  communityId: string | null;
  currentUserId?: string | null;
  onClose: () => void;
  onSelectGroup?: (conversationId: string) => void;
  onCommunityChanged?: () => void;
  onPickAvatar?: (communityId: string) => void;
}

export function CommunityInfoModal({
  communityId,
  currentUserId,
  onClose,
  onSelectGroup,
  onCommunityChanged,
  onPickAvatar,
}: CommunityInfoModalProps) {
  const [detail, setDetail] = useState<CommunityDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!communityId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await communitiesApi.detail(communityId);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load community info.");
    } finally {
      setLoading(false);
    }
  }, [communityId]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (communityId) {
        void loadDetail();
      } else {
        setDetail(null);
        setEditing(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [communityId, loadDetail]);

  if (!communityId || typeof document === "undefined") return null;

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !draftName.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await communitiesApi.update(detail.community_id, {
        name: draftName.trim(),
        description: draftDesc.trim() || null,
      });
      setEditing(false);
      await loadDetail();
      onCommunityChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update community.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleRole(m: CommunityMember) {
    if (!detail) return;
    setBusyId(m.user.user_id);
    setError(null);
    try {
      await communitiesApi.updateMemberRole(
        detail.community_id,
        m.user.user_id,
        m.role === "admin" ? "member" : "admin",
      );
      await loadDetail();
      onCommunityChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeMember(m: CommunityMember) {
    if (!detail) return;
    setBusyId(m.user.user_id);
    setError(null);
    try {
      await communitiesApi.removeMember(detail.community_id, m.user.user_id);
      await loadDetail();
      onCommunityChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleLeave() {
    if (!detail) return;
    if (!window.confirm(`Leave community "${detail.name}"?`)) return;
    setSaving(true);
    try {
      await communitiesApi.leave(detail.community_id);
      onCommunityChanged?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave community.");
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="card flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-4 py-3 text-white">
          <h3 className="text-[14px] font-bold">Community Info</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close community info"
            className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <p className="rounded-lg bg-loss-soft px-3 py-2 text-[12px] font-medium text-loss">
              {error}
            </p>
          )}

          {loading || !detail ? (
            <p className="py-10 text-center text-[12.5px] text-muted">
              Loading community info...
            </p>
          ) : (
            <>
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  {detail.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={detail.avatar_url}
                      alt={detail.name}
                      className="h-20 w-20 rounded-2xl object-cover ring-4 ring-brand-soft"
                    />
                  ) : (
                    <span className="grid h-20 w-20 place-items-center rounded-2xl bg-brand text-2xl font-bold text-white ring-4 ring-brand-soft">
                      {detail.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  {detail.is_admin && onPickAvatar && (
                    <button
                      type="button"
                      onClick={() => onPickAvatar(detail.community_id)}
                      title="Change community photo"
                      className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full bg-brand text-[12px] text-white shadow ring-2 ring-surface cursor-pointer"
                    >
                      📷
                    </button>
                  )}
                </div>

                {editing ? (
                  <form onSubmit={saveEdit} className="mt-3 w-full space-y-2 text-left">
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      maxLength={80}
                      required
                      className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] font-semibold outline-none focus:border-brand"
                    />
                    <textarea
                      value={draftDesc}
                      onChange={(e) => setDraftDesc(e.target.value)}
                      maxLength={280}
                      rows={2}
                      placeholder="Community description..."
                      className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[12px] outline-none focus:border-brand"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="rounded-lg border border-line px-3 py-1 text-[11.5px] font-semibold text-muted cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-lg bg-brand px-3 py-1 text-[11.5px] font-semibold text-white cursor-pointer"
                      >
                        {saving ? "Saving..." : "Save"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <h4 className="text-[16px] font-bold text-foreground">
                        {detail.name}
                      </h4>
                      {detail.is_admin && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftName(detail.name);
                            setDraftDesc(detail.description || "");
                            setEditing(true);
                          }}
                          title="Edit community info"
                          className="text-[12px] text-brand hover:underline cursor-pointer"
                        >
                          ✎
                        </button>
                      )}
                    </div>
                    <p className="text-[11.5px] text-muted">
                      Community · {detail.member_count}{" "}
                      {detail.member_count === 1 ? "member" : "members"} ·{" "}
                      {detail.groups.length}{" "}
                      {detail.groups.length === 1 ? "group" : "groups"}
                    </p>
                    {detail.description && (
                      <p className="mt-2 w-full rounded-xl bg-surface-alt px-3 py-2 text-[12px] text-ink-soft">
                        {detail.description}
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Verified P&L & Stats */}
              <PnlStatsSummaryCard
                stats={detail.pnl_stats}
                title="Community Verified P&L & Stats"
                onNavigate={onClose}
              />

              {/* Channels & Groups */}
              <div>
                <p className="mb-2 text-[11.5px] font-bold uppercase tracking-wider text-muted">
                  Channels & Groups ({detail.groups.length})
                </p>
                <div className="space-y-1.5">
                  {detail.groups.map((g) => (
                    <button
                      key={g.conversation_id}
                      type="button"
                      onClick={() => {
                        onSelectGroup?.(g.conversation_id);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-line bg-surface-alt/50 px-3 py-2 text-left hover:border-brand/40 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[12.5px] font-semibold text-foreground">
                            {g.is_announcement ? "📢 " : "# "}
                            {g.name}
                          </p>
                          <VerifiedCumulativePnlPill
                            amount={g.cumulative_verified_pnl ?? 0}
                            sharesCount={g.verified_shares_count ?? 0}
                            compact
                          />
                        </div>
                        <p className="text-[10.5px] text-muted">
                          {g.post_permission === "admins"
                            ? "Only admins can send messages"
                            : g.post_permission === "selected"
                              ? "Selected members & admins"
                              : "Everyone can send messages"}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-brand">
                        Open &rarr;
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Members List */}
              <div>
                <p className="mb-2 text-[11.5px] font-bold uppercase tracking-wider text-muted">
                  Members ({detail.members.length})
                </p>
                <div className="divide-y divide-line rounded-xl border border-line bg-surface overflow-hidden">
                  {detail.members.map((m) => {
                    const isMe = m.user.user_id === currentUserId;
                    const isMemberAdmin = m.role === "admin";
                    return (
                      <div
                        key={m.user.user_id}
                        className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <Link
                          href={`/u/${m.user.username}`}
                          onClick={onClose}
                          className="flex items-center gap-2.5 min-w-0 hover:opacity-85"
                        >
                          <UserAvatar user={m.user} className="h-8 w-8 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-[12.5px] font-semibold text-foreground">
                                {m.user.display_name}
                                {isMe ? " (You)" : ""}
                              </span>
                              {m.user.is_verified_publisher && (
                                <VerifiedBadge size="sm" label="" />
                              )}
                              {isMemberAdmin && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400">
                                  Admin
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-muted">
                              @{m.user.username}
                            </p>
                          </div>
                        </Link>

                        {detail.is_admin && !isMe && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === m.user.user_id}
                              onClick={() => void toggleRole(m)}
                              className="rounded-lg border border-line bg-surface-alt px-2 py-1 text-[10.5px] font-semibold text-ink-soft hover:border-brand/40 cursor-pointer"
                            >
                              {isMemberAdmin ? "Dismiss" : "Make Admin"}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === m.user.user_id}
                              onClick={() => void removeMember(m)}
                              className="rounded-lg border border-loss/30 bg-loss-soft/50 px-2 py-1 text-[10.5px] font-semibold text-loss hover:bg-loss-soft cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {detail.is_member && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleLeave()}
                  className="w-full rounded-xl border border-loss/35 bg-loss-soft px-3 py-2 text-[12px] font-semibold text-loss hover:bg-loss hover:text-white transition-colors cursor-pointer"
                >
                  Leave Community
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
