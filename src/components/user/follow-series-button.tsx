"use client";

import React, { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

export function FollowSeriesButton({
  contentUrl,
  title,
  posterUrl = "",
  backdropUrl = ""
}: {
  contentUrl: string;
  title: string;
  posterUrl?: string;
  backdropUrl?: string;
}) {
  const { user, authFetch, openAuthModal } = useAuth();
  const [following, setFollowing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    if (!user || !contentUrl) {
      setFollowing(false);
      setLoaded(true);
      return;
    }

    authFetch(`/api/user/followed-series?url=${encodeURIComponent(contentUrl)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setFollowing(Boolean(json?.following));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.uid, contentUrl, authFetch]);

  const toggle = async () => {
    if (!user) {
      openAuthModal({ mode: "signin", reason: `Sign in to follow "${title}" for new-episode alerts.` });
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (following) {
        const res = await authFetch("/api/user/followed-series", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentUrl })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error?.message || "Could not unfollow series.");
        setFollowing(false);
        toast.info("New-episode alerts disabled.");
      } else {
        const res = await authFetch("/api/user/followed-series", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentUrl, title, posterUrl, backdropUrl })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error?.message || "Could not follow series.");
        setFollowing(true);
        toast.success("Following series. You’ll be notified when new episodes appear.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Followed-series update failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      size="sm"
      variant={following ? "secondary" : "ghost"}
      className="sm:h-10 sm:px-3"
      onClick={toggle}
      disabled={busy || !loaded}
      aria-pressed={following}
      title={following ? "Disable new-episode alerts" : "Follow series for new-episode alerts"}
    >
      {following ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
      {following ? "Following" : "Follow Series"}
    </Button>
  );
}
