"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { useAuth } from "@/components/AuthProvider";
import { AvatarCropModal } from "@/components/AvatarCropModal";
import { CommunityInfoModal } from "@/components/CommunityInfoModal";
import { MessagesPanel } from "@/components/MessagesPanel";
import { VerifiedCumulativePnlPill } from "@/components/PnlStatsDisplay";
import { UserAvatar } from "@/components/UserAvatar";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { communitiesApi, mediaApi, publicApi, socialApi } from "@/lib/api";
import { formatINR, initials, pnlTone } from "@/lib/format";
import type { CommunityItem, LeaderboardEntry, PublicUser } from "@/lib/types";

function CommunityContent() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const initialChat = searchParams.get("chat");
  const initialConv = searchParams.get("conv");

  const [selectedChat, setSelectedChat] = useState<string | null | undefined>(
    undefined,
  );
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConv);
  const activeChat = selectedChat !== undefined ? selectedChat : initialChat;
  const [leftTab, setLeftTab] = useState<"communities" | "traders">(
    initialChat ? "traders" : "communities",
  );
  const [query, setQuery] = useState("");
  const [searchTraders, setSearchTraders] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [topTraders, setTopTraders] = useState<LeaderboardEntry[]>([]);
  const [loadingTop, setLoadingTop] = useState(true);

  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [loadingCommunities, setLoadingCommunities] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCommAvatar, setNewCommAvatar] = useState<string | null>(null);
  const [commCropTarget, setCommCropTarget] = useState<{
    communityId: string | null;
    file: File;
  } | null>(null);
  const [uploadingCommAvatar, setUploadingCommAvatar] = useState(false);
  const [creatingCommunity, setCreatingCommunity] = useState(false);
  const [addingGroupFor, setAddingGroupFor] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupPerm, setNewGroupPerm] = useState<"everyone" | "admins" | "selected">("everyone");
  const [infoCommunityId, setInfoCommunityId] = useState<string | null>(null);
  const [communityFilter, setCommunityFilter] = useState("");
  const [communityError, setCommunityError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await publicApi.leaderboard({
          scope: "all_time",
          sort: "best",
          limit: 12,
        });
        if (!cancelled) setTopTraders(res.entries);
      } catch {
        // Ignore
      } finally {
        if (!cancelled) setLoadingTop(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await communitiesApi.list();
        if (!cancelled) setCommunities(list);
      } catch {
        // Ignore
      } finally {
        if (!cancelled) setLoadingCommunities(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, user?.user_id]);

  async function handleCreateCommunity(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || creatingCommunity) return;
    setCreatingCommunity(true);
    setCommunityError(null);
    try {
      const created = await communitiesApi.create(
        name,
        newDesc.trim() || undefined,
        newCommAvatar,
      );
      setCommunities((prev) => [created, ...prev]);
      setNewName("");
      setNewDesc("");
      setNewCommAvatar(null);
      setCreateOpen(false);
      if (created.groups[0]) {
        setSelectedChat(null);
        setSelectedConvId(created.groups[0].conversation_id);
      }
    } catch (err) {
      setCommunityError(
        err instanceof Error ? err.message : "Could not create community.",
      );
    } finally {
      setCreatingCommunity(false);
    }
  }

  async function handleJoinCommunity(communityId: string) {
    setCommunityError(null);
    try {
      const updated = await communitiesApi.join(communityId);
      setCommunities((prev) =>
        prev.map((c) => (c.community_id === communityId ? updated : c)),
      );
    } catch (err) {
      setCommunityError(
        err instanceof Error ? err.message : "Please sign in to join communities.",
      );
    }
  }

  function handleCommunityAvatarUpload(
    communityId: string,
    file: File,
  ) {
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      setCommunityError("Please choose an image under 10 MB.");
      return;
    }
    setCommunityError(null);
    setCommCropTarget({ communityId, file });
  }

  async function confirmCommunityAvatarCrop(croppedFile: File) {
    if (!commCropTarget) return;
    setUploadingCommAvatar(true);
    setCommunityError(null);
    try {
      const uploaded = await mediaApi.presignAndUpload(croppedFile);
      if (commCropTarget.communityId === null) {
        setNewCommAvatar(uploaded.media_url);
      } else {
        const updated = await communitiesApi.update(commCropTarget.communityId, {
          avatar_url: uploaded.media_url,
        });
        setCommunities((prev) =>
          prev.map((c) =>
            c.community_id === commCropTarget.communityId ? updated : c,
          ),
        );
      }
      setCommCropTarget(null);
    } catch (err) {
      setCommunityError(
        err instanceof Error ? err.message : "Could not update community photo.",
      );
    } finally {
      setUploadingCommAvatar(false);
    }
  }

  async function handleAddGroup(e: React.FormEvent, communityId: string) {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    setCommunityError(null);
    try {
      const grp = await communitiesApi.createGroup(
        communityId,
        name,
        newGroupPerm,
      );
      setCommunities((prev) =>
        prev.map((c) =>
          c.community_id === communityId
            ? { ...c, groups: [...c.groups, grp] }
            : c,
        ),
      );
      setNewGroupName("");
      setNewGroupPerm("everyone");
      setAddingGroupFor(null);
      setSelectedChat(null);
      setSelectedConvId(grp.conversation_id);
    } catch (err) {
      setCommunityError(
        err instanceof Error ? err.message : "Could not add group.",
      );
    }
  }

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await socialApi.search(q, 10);
        if (!cancelled) setSearchTraders(res.traders);
      } catch {
        if (!cancelled) setSearchTraders([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
      {/* Community Hero Strip */}
      <section className="rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] px-6 py-5 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight">
              NetPnL Trader Community
            </h1>
            <p className="mt-1 text-[13px] text-blue-100/85">
              Find verified traders, start direct conversations, and discuss strategies.
            </p>
          </div>
          <div className="w-full md:w-80">
            <input
              type="search"
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                if (val.trim().length < 2) {
                  setSearchTraders([]);
                  setSearching(false);
                } else {
                  setSearching(true);
                }
              }}
              placeholder="Find a trader by name or @handle..."
              className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-[13px] text-white placeholder:text-blue-200/70 focus:border-blue-300 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Main Split: Communities & Trader Directory + Full Messages Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Communities & Trader Discovery */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-line bg-surface p-1">
              <button
                type="button"
                onClick={() => setLeftTab("communities")}
                className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  leftTab === "communities" && query.trim().length < 2
                    ? "bg-brand text-white"
                    : "text-ink-soft hover:text-foreground"
                }`}
              >
                Communities
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("traders")}
                className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  leftTab === "traders" || query.trim().length >= 2
                    ? "bg-brand text-white"
                    : "text-ink-soft hover:text-foreground"
                }`}
              >
                Traders Directory
              </button>
            </div>

            {isAuthenticated && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="rounded-xl bg-brand px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-2xs hover:bg-brand-dark cursor-pointer"
              >
                + New Community
              </button>
            )}
          </div>

          {communityError && (
            <p className="rounded-xl border border-loss/30 bg-loss-soft px-3.5 py-2 text-[12px] font-medium text-loss">
              {communityError}
            </p>
          )}

          {leftTab === "communities" && query.trim().length < 2 ? (
            <div className="space-y-3">
              {!loadingCommunities && communities.length > 0 && (
                <input
                  type="search"
                  value={communityFilter}
                  onChange={(e) => setCommunityFilter(e.target.value)}
                  placeholder="Search communities by name or topic..."
                  className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
                />
              )}
              {loadingCommunities ? (
                <div className="card p-6 text-center text-[12.5px] text-muted">
                  Loading communities...
                </div>
              ) : communities.length === 0 ? (
                <div className="card p-8 text-center">
                  <p className="text-[14px] font-bold text-foreground">
                    No communities yet
                  </p>
                  <p className="mt-1 text-[12.5px] text-muted">
                    Create a WhatsApp-style trading community with an Announcements channel and topic groups.
                  </p>
                  {isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => setCreateOpen(true)}
                      className="mt-4 rounded-xl bg-brand px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                    >
                      + Create First Community
                    </button>
                  )}
                </div>
              ) : (
                communities
                  .filter((c) => {
                    const q = communityFilter.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      c.name.toLowerCase().includes(q) ||
                      (c.description || "").toLowerCase().includes(q)
                    );
                  })
                  .map((c) => (
                  <div key={c.community_id} className="card overflow-hidden">
                    <div className="flex flex-col gap-2.5 border-b border-line bg-surface-alt/40 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        {c.is_admin ? (
                          <label
                            title="Change community photo"
                            className="group/cavatar relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-xl"
                          >
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) void handleCommunityAvatarUpload(c.community_id, f);
                              }}
                            />
                            {c.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={c.avatar_url}
                                alt={c.name}
                                className="h-10 w-10 object-cover"
                              />
                            ) : (
                              <span className="grid h-10 w-10 place-items-center bg-brand/15 text-[14px] font-bold text-brand">
                                {initials(c.name)}
                              </span>
                            )}
                            <span className="absolute inset-0 grid place-items-center bg-black/45 text-[11px] text-white opacity-0 transition-opacity group-hover/cavatar:opacity-100">
                              📷
                            </span>
                          </label>
                        ) : c.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.avatar_url}
                            alt={c.name}
                            className="h-10 w-10 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-[14px] font-bold text-brand">
                            {initials(c.name)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInfoCommunityId(c.community_id)}
                              className="truncate text-left text-[14px] font-bold text-foreground hover:text-brand cursor-pointer"
                            >
                              {c.name}
                            </button>
                            <VerifiedCumulativePnlPill
                              amount={c.cumulative_verified_pnl ?? 0}
                              sharesCount={c.verified_shares_count ?? 0}
                            />
                            {c.is_admin ? (
                              <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                Admin
                              </span>
                            ) : c.is_member ? (
                              <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
                                Joined
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-[12px] text-muted">
                            {c.member_count} {c.member_count === 1 ? "member" : "members"}
                            {c.description ? ` · ${c.description}` : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInfoCommunityId(c.community_id)}
                          title="Community Info"
                          aria-label="Community Info"
                          className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-ink-soft hover:border-brand/40 hover:text-brand cursor-pointer"
                        >
                          ⓘ Info
                        </button>
                        {c.is_admin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAddingGroupFor(
                                addingGroupFor === c.community_id
                                  ? null
                                  : c.community_id,
                              );
                              setNewGroupName("");
                              setNewGroupPerm("everyone");
                            }}
                            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-ink-soft hover:border-brand/40 hover:text-brand cursor-pointer"
                          >
                            + Group
                          </button>
                        ) : !c.is_member ? (
                          <button
                            type="button"
                            onClick={() => void handleJoinCommunity(c.community_id)}
                            className="rounded-lg bg-brand px-3 py-1 text-[12px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                          >
                            Join
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {addingGroupFor === c.community_id && (
                      <form
                        onSubmit={(e) => void handleAddGroup(e, c.community_id)}
                        className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-alt/60 px-4 py-2.5"
                      >
                        <input
                          type="text"
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                          placeholder="New group name (e.g. Nifty Scalping)..."
                          maxLength={80}
                          autoFocus
                          className="min-w-[160px] flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-foreground focus:border-brand focus:outline-none"
                        />
                        {c.is_admin && (
                          <select
                            value={newGroupPerm}
                            onChange={(e) =>
                              setNewGroupPerm(
                                e.target.value as "everyone" | "admins" | "selected",
                              )
                            }
                            aria-label="Who can send messages"
                            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11.5px] font-medium text-foreground focus:border-brand focus:outline-none"
                          >
                            <option value="everyone">Everyone can post</option>
                            <option value="admins">Only admins</option>
                            <option value="selected">Selected members</option>
                          </select>
                        )}
                        <button
                          type="submit"
                          disabled={!newGroupName.trim()}
                          className="rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                    )}

                    <div className="divide-y divide-line">
                      {c.groups.map((g, idx) => (
                        <button
                          key={g.conversation_id}
                          type="button"
                          onClick={async () => {
                            if (!c.is_member) {
                              await handleJoinCommunity(c.community_id);
                            }
                            setSelectedChat(null);
                            setSelectedConvId(g.conversation_id);
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-alt cursor-pointer ${
                            selectedConvId === g.conversation_id
                              ? "bg-brand-soft/40"
                              : ""
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-surface-sunken text-[12px]">
                              {g.is_announcement || (idx === 0 && g.name.includes("Announcements"))
                                ? "📢"
                                : "💬"}
                            </span>
                            <span className="truncate text-[13px] font-semibold text-foreground">
                              {g.name}
                            </span>
                            <VerifiedCumulativePnlPill
                              amount={g.cumulative_verified_pnl ?? 0}
                              sharesCount={g.verified_shares_count ?? 0}
                              compact
                            />
                            {g.post_permission === "admins" && (
                              <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                Admins only
                              </span>
                            )}
                            {g.post_permission === "selected" && (
                              <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
                                Selected
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-brand">
                            Open &rarr;
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-[14px] font-bold text-foreground">
                {query.trim().length >= 2
                  ? `Search Results for "${query.trim()}"`
                  : "Featured Traders to Connect With"}
              </h2>
              <Link
                href="/leaderboard"
                className="text-[12px] font-semibold text-brand hover:underline"
              >
                Full Leaderboard &rarr;
              </Link>
            </div>

            <div className="divide-y divide-line">
              {query.trim().length >= 2 ? (
                searching ? (
                  <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                    Searching traders...
                  </p>
                ) : searchTraders.length === 0 ? (
                  <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                    No traders found matching &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  searchTraders.map((t) => (
                    <div
                      key={t.user_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-alt transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar user={t} className="h-10 w-10 text-[12px]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/u/${t.username}`}
                              className="truncate text-[13.5px] font-bold text-foreground hover:text-brand"
                            >
                              {t.display_name}
                            </Link>
                            {t.is_verified_publisher && (
                              <VerifiedBadge size="sm" label="" />
                            )}
                            <TraderTag tag={t.trader_tag} size="xs" />
                          </div>
                          <p className="truncate text-[12px] text-muted">
                            @{t.username}
                            {t.bio ? ` · ${t.bio}` : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedConvId(null);
                          setSelectedChat(t.username);
                        }}
                        className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                      >
                        Message
                      </button>
                    </div>
                  ))
                )
              ) : loadingTop ? (
                <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                  Loading traders...
                </p>
              ) : (
                topTraders.map((entry) => {
                  const val = entry.total_pnl || entry.net_pnl;
                  const tone = pnlTone(val);
                  return (
                    <div
                      key={entry.user.user_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-alt transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          user={entry.user}
                          className="h-10 w-10 text-[12px]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/u/${entry.user.username}`}
                              className="truncate text-[13.5px] font-bold text-foreground hover:text-brand"
                            >
                              {entry.user.display_name}
                            </Link>
                            {(entry.is_verified ||
                              entry.user.is_verified_publisher) && (
                              <VerifiedBadge size="sm" label="" />
                            )}
                            <TraderTag tag={entry.user.trader_tag} size="xs" />
                          </div>
                          <p className="truncate text-[12px] text-muted">
                            @{entry.user.username} &middot;{" "}
                            <span
                              className={`numeric font-semibold ${
                                tone === "loss" ? "text-loss" : "text-profit"
                              }`}
                            >
                              {formatINR(val)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/u/${entry.user.username}`}
                          className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-ink-soft hover:bg-surface-sunken hover:text-foreground"
                        >
                          Profile
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedConvId(null);
                            setSelectedChat(entry.user.username);
                          }}
                          className="rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                        >
                          Message
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          )}
        </div>

        {/* Right: Dedicated Messages Panel */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 lg:self-start">
          <MessagesPanel
            activeChatUsername={activeChat}
            activeConversationId={selectedConvId}
            onSelectChat={(u) => setSelectedChat(u)}
            onSelectConversation={(id) => setSelectedConvId(id)}
          />
        </div>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateCommunity}
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-foreground">
                Create Trading Community
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-muted hover:text-foreground cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-[12px] text-muted">
              A community groups related chat rooms together and starts with an Announcements group.
            </p>
            <div>
              <label className="block text-[12px] font-semibold text-foreground mb-1">
                Community Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. BankNifty Options Desk"
                maxLength={80}
                required
                autoFocus
                className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-foreground mb-1">
                Description (optional)
              </label>
              <textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="What is this community about?"
                maxLength={300}
                rows={2}
                className="w-full rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-foreground mb-1">
                Community Photo (optional)
              </label>
              <div className="flex items-center gap-3">
                {newCommAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={newCommAvatar}
                    alt="Community preview"
                    className="h-10 w-10 rounded-xl object-cover border border-line"
                  />
                ) : (
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/15 text-[13px] font-bold text-brand">
                    {initials(newName || "C")}
                  </span>
                )}
                <label className="rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-[12px] font-semibold text-foreground hover:border-brand/40 cursor-pointer">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      if (!f.type.startsWith("image/") || f.size > 10 * 1024 * 1024) {
                        setCommunityError("Please choose an image under 10 MB.");
                        return;
                      }
                      setCommunityError(null);
                      setCommCropTarget({ communityId: null, file: f });
                    }}
                  />
                  {uploadingCommAvatar ? "Uploading..." : newCommAvatar ? "Change Photo" : "Upload Photo"}
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-line px-4 py-2 text-[12.5px] font-semibold text-ink-soft hover:bg-surface-alt cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingCommunity || !newName.trim()}
                className="rounded-xl bg-brand px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
              >
                {creatingCommunity ? "Creating..." : "Create Community"}
              </button>
            </div>
          </form>
        </div>
      )}

      <AvatarCropModal
        file={commCropTarget?.file ?? null}
        title="Adjust Community Photo"
        onCancel={() => setCommCropTarget(null)}
        onConfirm={confirmCommunityAvatarCrop}
      />

      <CommunityInfoModal
        communityId={infoCommunityId}
        currentUserId={user?.user_id}
        onClose={() => setInfoCommunityId(null)}
        onSelectGroup={(convId) => {
          setSelectedChat(null);
          setSelectedConvId(convId);
        }}
        onCommunityChanged={() => {
          void communitiesApi.list().then(setCommunities).catch(() => {});
        }}
      />
    </div>
  );
}

export default function CommunityPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-10 text-center text-[13px] text-muted">
          Loading community...
        </div>
      }
    >
      <CommunityContent />
    </Suspense>
  );
}
