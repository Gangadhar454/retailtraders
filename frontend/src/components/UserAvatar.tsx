"use client";

import { avatarInk, avatarTint, initials } from "@/lib/format";

interface AvatarLike {
  display_name: string;
  username?: string;
  avatar_seed?: string;
  avatar_url?: string | null;
}

export function UserAvatar({
  user,
  className = "h-9 w-9 text-[12px]",
}: {
  user: AvatarLike;
  className?: string;
}) {
  if (user.avatar_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatar_url}
        alt={user.display_name}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  const seed = user.avatar_seed || user.username || user.display_name || "u";
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-bold ${className}`}
      style={{
        background: avatarTint(seed),
        color: avatarInk(seed),
      }}
    >
      {initials(user.display_name)}
    </span>
  );
}
