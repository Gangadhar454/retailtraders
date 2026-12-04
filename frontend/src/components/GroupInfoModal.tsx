"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";

import { PnlStatsSummaryCard } from "@/components/PnlStatsDisplay";
import { UserAvatar } from "@/components/UserAvatar";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { messagesApi } from "@/lib/api";
import type { GroupMember, PnlAggregateStats } from "@/lib/types";

interface GroupInfoModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  name: string;
  description: string | null;
  avatarUrl: string | null;
  isAnnouncement: boolean;
  postPermission: "everyone" | "admins" | "selected";
  isAdmin: boolean;
  currentUserId: string;
  createdAt?: string | null;
  members: GroupMember[];
  pnlStats?: PnlAggregateStats | null;
  onPickAvatar?: () => void;
  onRefresh: () => void;
  onLeaveOrDelete: (action: "left" | "deleted") => void;
}

const PERM_OPTIONS: {
  value: "everyone" | "admins" | "selected";
  label: string;
  hint: string;
}[] = [
  { value: "everyone", label: "Everyone", hint: "All members can send messages" },
  { value: "admins", label: "Only Admins", hint: "Only group admins can post" },
  {
    value: "selected",
    label: "Selected Members",
    hint: "Admins + members toggled below",
  },
];

export function GroupInfoModal({
  open,
  onClose,
  conversationId,
  name,
  description,
  avatarUrl,
  isAnnouncement,
  postPermission,
  isAdmin,
  currentUserId,
  createdAt,
  members,
  pnlStats,
  onPickAvatar,
  onRefresh,
  onLeaveOrDelete,
}: GroupInfoModalProps) {
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftDesc, setDraftDesc] = useState(description || "");
  const [addUsername, setAddUsername] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || typeof document === "undefined") return null;

  async function saveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!draftName.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await messagesApi.updateGroup(conversationId, {
        name: draftName.trim(),
        description: draftDesc.trim() || null,
      });
      setEditingMeta(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update group.");
    } finally {
      setSaving(false);
    }
  }

  async function setPermission(next: "everyone" | "admins" | "selected") {
    if (!isAdmin || saving) return;
    setSaving(true);
    setError(null);
    try {
      await messagesApi.updateGroup(conversationId, { post_permission: next });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update permission.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    const u = addUsername.trim().replace(/^@/, "");
    if (!u || saving) return;
    setSaving(true);
    setError(null);
    try {
      await messagesApi.addGroupMember(conversationId, u);
      setAddUsername("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add member.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleMemberRole(m: GroupMember) {
    setBusyId(m.user.user_id);
    setError(null);
    try {
      await messagesApi.updateGroupMember(conversationId, m.user.user_id, {
        role: m.role === "admin" ? "member" : "admin",
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleMemberCanSend(m: GroupMember) {
    setBusyId(m.user.user_id);
    setError(null);
    try {
      await messagesApi.updateGroupMember(conversationId, m.user.user_id, {
        can_send: !(m.can_send ?? true),
      });
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update posting access.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function removeMember(m: GroupMember) {
    setBusyId(m.user.user_id);
    setError(null);
    try {
      await messagesApi.removeGroupMember(conversationId, m.user.user_id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleLeave() {
    if (!window.confirm(`Leave "${name}"?`)) return;
    setSaving(true);
    try {
      await messagesApi.leaveGroup(conversationId);
      onClose();
      onLeaveOrDelete("left");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave group.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteChat() {
    if (
      !window.confirm(
        `Remove "${name}" from your chat list? Old messages will be hidden until new activity.`,
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      await messagesApi.deleteConversation(conversationId);
      onClose();
      onLeaveOrDelete("deleted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete chat.");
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
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-4 py-3 text-white">
          <h3 className="text-[14px] font-bold">
            {isAnnouncement ? "Announcement Channel Info" : "Group Info"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group info"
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

          {/* Avatar + Name + Description */}
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={name}
                  className="h-20 w-20 rounded-full object-cover ring-4 ring-brand-soft"
                />
              ) : (
                <span className="grid h-20 w-20 place-items-center rounded-full bg-[#1D63ED] text-white ring-4 ring-brand-soft">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-9 w-9">
                    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                  </svg>
                </span>
              )}
              {isAdmin && onPickAvatar && (
                <button
                  type="button"
                  onClick={onPickAvatar}
                  title="Change group photo"
                  className="absolute bottom-0 right-0 grid h-7 w-7 place-items-center rounded-full bg-brand text-[12px] text-white shadow ring-2 ring-surface cursor-pointer"
                >
                  📷
                </button>
              )}
            </div>

            {editingMeta ? (
              <form onSubmit={saveMeta} className="mt-3 w-full space-y-2 text-left">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={80}
                  required
                  placeholder="Group name"
                  className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] font-semibold outline-none focus:border-brand"
                />
                <textarea
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  maxLength={280}
                  rows={2}
                  placeholder="Add group description..."
                  className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[12px] outline-none focus:border-brand"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingMeta(false)}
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
                  <h4 className="text-[16px] font-bold text-foreground">{name}</h4>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(name);
                        setDraftDesc(description || "");
                        setEditingMeta(true);
                      }}
                      title="Edit group name & description"
                      className="text-[12px] text-brand hover:underline cursor-pointer"
                    >
                      ✎
                    </button>
                  )}
                </div>
                <p className="text-[11.5px] text-muted">
                  {isAnnouncement ? "Announcement Channel" : "Group"} · {members.length}{" "}
                  {members.length === 1 ? "member" : "members"}
                  {createdAt
                    ? ` · Created ${new Date(createdAt).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}`
                    : ""}
                </p>
                {description && (
                  <p className="mt-2 rounded-xl bg-surface-alt px-3 py-2 text-[12px] text-ink-soft w-full">
                    {description}
                  </p>
                )}
              </>
            )}
          </div>

          {/* Verified P&L & Stats */}
          <PnlStatsSummaryCard
            stats={pnlStats}
            title="Group Verified P&L & Stats"
            onNavigate={onClose}
          />

          {/* Messaging Permissions */}
          <div className="rounded-xl border border-line bg-surface-alt/50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-foreground">
                Who can send messages
              </span>
              {!isAdmin && (
                <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10.5px] font-semibold text-brand">
                  {PERM_OPTIONS.find((o) => o.value === postPermission)?.label ??
                    "Everyone"}
                </span>
              )}
            </div>
            {isAdmin ? (
              <div className="grid grid-cols-3 gap-1.5">
                {PERM_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving}
                    onClick={() => void setPermission(opt.value)}
                    title={opt.hint}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      postPermission === opt.value
                        ? "border-brand bg-brand text-white"
                        : "border-line bg-surface text-ink-soft hover:border-brand/40"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted">
                {PERM_OPTIONS.find((o) => o.value === postPermission)?.hint}
              </p>
            )}
          </div>

          {/* Add Member (Admin) */}
          {isAdmin && (
            <form onSubmit={handleAddMember} className="flex gap-2">
              <input
                type="text"
                value={addUsername}
                onChange={(e) => setAddUsername(e.target.value)}
                placeholder="Add member by @username"
                className="flex-1 rounded-xl border border-line bg-surface-alt px-3 py-2 text-[12.5px] outline-none focus:border-brand"
              />
              <button
                type="submit"
                disabled={saving || !addUsername.trim()}
                className="rounded-xl bg-brand px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
              >
                + Add
              </button>
            </form>
          )}

          {/* Members List */}
          <div>
            <p className="mb-2 text-[11.5px] font-bold uppercase tracking-wider text-muted">
              Members ({members.length})
            </p>
            <div className="divide-y divide-line rounded-xl border border-line bg-surface overflow-hidden">
              {members.map((m) => {
                const isMe = m.user.user_id === currentUserId;
                const isMemberAdmin = m.role === "admin";
                const canSend = m.can_send ?? true;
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
                      <div className="relative shrink-0">
                        <UserAvatar user={m.user} className="h-8 w-8" />
                        {m.is_online && (
                          <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-surface" />
                        )}
                      </div>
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

                    {isAdmin && !isMe && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {postPermission === "selected" && !isMemberAdmin && (
                          <button
                            type="button"
                            disabled={busyId === m.user.user_id}
                            onClick={() => void toggleMemberCanSend(m)}
                            title="Allow this member to send messages"
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                              canSend
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-line bg-surface-alt text-muted"
                            }`}
                          >
                            {canSend ? "Can Post ✓" : "Muted"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === m.user.user_id}
                          onClick={() => void toggleMemberRole(m)}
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

          {/* Footer Actions */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDeleteChat()}
              className="rounded-xl border border-line bg-surface-alt px-3 py-2 text-[12px] font-semibold text-ink-soft hover:border-loss/40 hover:text-loss cursor-pointer"
            >
              Delete Chat
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleLeave()}
              className="rounded-xl border border-loss/35 bg-loss-soft px-3 py-2 text-[12px] font-semibold text-loss hover:bg-loss hover:text-white transition-colors cursor-pointer"
            >
              Leave Group
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
