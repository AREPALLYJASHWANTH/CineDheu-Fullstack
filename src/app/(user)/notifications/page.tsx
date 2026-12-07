"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Crown, Download, ExternalLink, Film, Megaphone, Settings, ShieldAlert } from "lucide-react";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { useAuth } from "@/lib/client/auth-context";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import { Badge, Button, Card } from "@/components/shared/ui";
import { toast } from "sonner";

export default function NotificationsPage() {
  const { user, notifications, unreadCount, authFetch, openAuthModal } = useAuth();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <Bell className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Notification Inbox</h1>
        <p className="mt-2 text-xs text-[#A1A1AA]">
          Sign in to see app updates, maintenance alerts, VIP status events, and announcements.
        </p>
        <div className="mt-5">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to view notifications." })}>
            Sign in
          </Button>
        </div>
      </div>
    );
  }

  const markRead = async (id: string) => {
    try {
      const res = await authFetch(`/api/user/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      if (!res.ok) {
        await setDoc(doc(getFirebaseClientDb(), "users", user.uid, "notifications", id), {
          read: true,
          readAt: serverTimestamp()
        }, { merge: true });
      }
    } catch {
      toast.error("Could not mark notification as read.");
    }
  };

  const markAllRead = async () => {
    try {
      const res = await authFetch("/api/user/notifications/read-all", { method: "POST" });
      if (!res.ok) {
        const unread = notifications.filter((n) => !n.read);
        await Promise.all(
          unread.map((n) =>
            setDoc(
              doc(getFirebaseClientDb(), "users", user.uid, "notifications", n.id),
              { read: true, readAt: serverTimestamp() },
              { merge: true }
            )
          )
        );
      }
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Could not mark all notifications as read.");
    }
  };

  const list = filter === "unread" ? notifications.filter((n) => !n.read) : notifications;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Inbox</span>
          <h1 className="font-display text-2xl font-extrabold text-white">Notifications</h1>
          <p className="text-xs text-[#A1A1AA]">{unreadCount} unread of {notifications.length} total</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === "all" ? "bg-[#E50936] text-white" : "bg-[#11131A] text-[#A1A1AA]"}`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter("unread")}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === "unread" ? "bg-[#E50936] text-white" : "bg-[#11131A] text-[#A1A1AA]"}`}
          >
            Unread ({unreadCount})
          </button>
          <Button size="sm" variant="secondary" disabled={unreadCount === 0} onClick={markAllRead}>
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </Button>
        </div>
      </div>

      {list.length === 0 ? (
        <Card className="p-10 text-center">
          <Bell className="mx-auto mb-2 h-8 w-8 text-[#71717A]" />
          <p className="text-sm font-bold text-white">No notifications to show</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((n) => {
            const Icon = n.vipEvent
              ? Crown
              : n.type === "app_update"
                ? Download
                : n.type === "new_episode"
                  ? Film
                  : n.type === "maintenance"
                    ? Settings
                    : n.type === "security_notice"
                      ? ShieldAlert
                      : Megaphone;
            return (
              <div
                key={n.id}
                className={`rounded-2xl border p-4 transition-colors ${
                  n.read ? "border-white/10 bg-[#11131A]" : "border-[#E50936]/35 bg-[#181B25]"
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-xl ${n.vipEvent ? "bg-[#FBBF24]/15 text-[#FBBF24]" : "bg-[#E50936]/15 text-[#FF2D55]"}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.read && <span className="h-2 w-2 rounded-full bg-[#E50936]" />}
                      <strong className="break-words text-sm text-white">{n.title}</strong>
                      <Badge tone={n.vipEvent ? "gold" : n.type === "security_notice" ? "red" : "default"}>
                        {n.vipEvent || n.type}
                      </Badge>
                      {n.version && <Badge tone="green">v{n.version}</Badge>}
                      {n.channel && <Badge>{n.channel}</Badge>}
                      {n.createdAt && (
                        <span className="ml-auto text-[11px] text-[#71717A]">
                          {new Date(n.createdAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <p className="break-words text-xs leading-relaxed text-[#D4D4D8]">{n.message}</p>
                    {n.releaseNotes && (
                      <p className="rounded-xl bg-[#08090D] p-2.5 text-[11px] text-[#A1A1AA]">{n.releaseNotes}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {n.downloadUrl && (
                        <a href={n.downloadUrl} target="_blank" rel="noopener noreferrer" onClick={() => markRead(n.id)}>
                          <Button size="sm">
                            <Download className="h-3.5 w-3.5" /> Download Update
                          </Button>
                        </a>
                      )}
                      {n.link && (
                        <Link href={n.link} onClick={() => markRead(n.id)}>
                          <Button size="sm" variant="secondary">
                            <ExternalLink className="h-3.5 w-3.5" /> Open
                          </Button>
                        </Link>
                      )}
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => markRead(n.id)}
                          className="text-xs font-semibold text-[#A1A1AA] hover:text-white"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
