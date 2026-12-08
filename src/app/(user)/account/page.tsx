"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { sendEmailVerification, updateProfile } from "firebase/auth";
import { getToken } from "firebase/messaging";
import { Bell, BellRing, Check, Cloud, Copy, Crown, LayoutDashboard, Lock, LogOut, MessageSquare, Send, Shield, Sparkles, User as UserIcon } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  normalizeNotificationPreferences,
  type NotificationCategory,
  type NotificationChannel
} from "@/lib/notification-preferences";
import { summarizeViewingStats, viewingBadges } from "@/lib/viewing-stats";
import { getFirebaseClientMessaging, getPublicVapidKey, isVapidConfigured } from "@/lib/firebase/client";
import { Badge, Button, Card, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AccountPage() {
  const { user, isAdmin, isVip, vip, unreadCount, authFetch, openAuthModal, resetPassword, signOut, refreshSessionAndVip } = useAuth();
  const { cloudSyncEnabled, enableCloudSync, disableCloudSync, progress, watchlist, prefs, updatePrefs } = useLibrary();

  const [displayName, setDisplayName] = useState(user?.displayName || "");
  const [savingName, setSavingName] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [devices, setDevices] = useState<Array<{ installationId: string; platform?: string; updatedAt?: string }>>([]);

  useEffect(() => {
    setDisplayName(user?.displayName || "");
  }, [user?.displayName]);

  useEffect(() => {
    if (!user) return;
    authFetch("/api/user/devices", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.devices)) setDevices(j.devices);
      })
      .catch(() => {});
  }, [user, authFetch]);

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <UserIcon className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Your NovaFilm Account</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Sign in or register to unlock cloud sync, reviews, notifications, and NovaFilm VIP membership.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => openAuthModal({ mode: "signin" })}>Sign in</Button>
          <Button variant="secondary" onClick={() => openAuthModal({ mode: "register" })}>Create account</Button>
        </div>
      </div>
    );
  }

  const name = user.displayName || user.email?.split("@")[0] || "NovaFilm Member";
  const viewingStats = summarizeViewingStats(progress, watchlist);
  const profileBadges = viewingBadges(viewingStats, isVip);
  const notificationPreferences = normalizeNotificationPreferences(prefs.notificationPreferences);

  const setNotificationChannel = (category: NotificationCategory, channel: NotificationChannel, enabled: boolean) => {
    updatePrefs({
      notificationPreferences: {
        ...notificationPreferences,
        [category]: { ...notificationPreferences[category], [channel]: enabled }
      }
    });
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) return;
    setSavingName(true);
    try {
      await updateProfile(user, { displayName: trimmed });
      const res = await authFetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed })
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error?.message || "Failed to save display name on server.");
      }
      await refreshSessionAndVip();
      toast.success("Display name updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update display name.");
    } finally {
      setSavingName(false);
    }
  };

  const handleRegisterPush = async () => {
    if (!isVapidConfigured()) {
      toast.warning("Web push is blocked: NEXT_PUBLIC_FIREBASE_VAPID_KEY is not configured.");
      return;
    }
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.warning("Browser notification permission was denied.");
        return;
      }
      const messaging = await getFirebaseClientMessaging();
      if (!messaging) {
        toast.warning("Firebase Messaging is not supported in this browser.");
        return;
      }
      const vapidKey = getPublicVapidKey();
      const swReg =
        "serviceWorker" in navigator
          ? await navigator.serviceWorker
              .register("/firebase-messaging-sw.js", { scope: "/firebase-cloud-messaging-push-scope" })
              .catch(() => undefined)
          : undefined;
      const token = await getToken(messaging, {
        vapidKey,
        ...(swReg ? { serviceWorkerRegistration: swReg } : {})
      });
      if (!token) {
        toast.error("Could not retrieve FCM token.");
        return;
      }
      const installId = localStorage.getItem("cinedheu:v2:installId") || `web_${Date.now().toString(36)}`;
      localStorage.setItem("cinedheu:v2:installId", installId);
      const res = await authFetch("/api/user/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installationId: installId, token, platform: "web", pushEnabled: true })
      });
      if (!res.ok) throw new Error("Failed to register device.");
      toast.success("Push notifications enabled for this device");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not enable push notifications.");
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Identity</span>
        <h1 className="font-display text-2xl font-extrabold text-white">Account &amp; Sync</h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E50936]/20 text-lg font-extrabold text-[#FF2D55]">
                {name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-white">{name}</h2>
                  {isVip && <VipBadge />}
                  {isAdmin && <Badge tone="primary">Administrator</Badge>}
                </div>
                <p className="truncate text-xs text-[#A1A1AA]">{user.email}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge tone={user.emailVerified ? "green" : "orange"}>
                    {user.emailVerified ? "Email verified" : "Email unverified"}
                  </Badge>
                  <Badge tone={isVip ? "gold" : "default"}>
                    {isVip ? "VIP Active" : "FREE Plan"}
                  </Badge>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveName} className="flex flex-wrap gap-2 pt-2">
              <input
                type="text"
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={name}
                aria-label="Display name"
                className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#181B25] px-3.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
              />
              <Button type="submit" disabled={savingName}>
                <Check className="h-4 w-4" /> Save Name
              </Button>
            </form>

            <div className="flex flex-wrap gap-2 pt-1">
              {!user.emailVerified && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await sendEmailVerification(user);
                      toast.success("Verification email sent.");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not send verification email.");
                    }
                  }}
                >
                  <Send className="h-3.5 w-3.5" /> Verify Email
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (!user.email) return;
                  try {
                    await resetPassword(user.email);
                    toast.success("Password reset link sent.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not send password reset email.");
                  }
                }}
              >
                <Lock className="h-3.5 w-3.5" /> Reset Password
              </Button>
              {isAdmin && (
                <Link href="/admin">
                  <Button size="sm" variant="secondary">
                    <LayoutDashboard className="h-3.5 w-3.5" /> Admin Dashboard
                  </Button>
                </Link>
              )}
              <Button size="sm" variant="danger" onClick={signOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </Button>
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Cloud className="h-4 w-4 text-[#E50936]" /> Cloud Sync
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Sync your watchlist, continue watching progress, and playback preferences across devices.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs">
              <span>{cloudSyncEnabled ? "Cloud sync is active" : "Cloud sync is currently paused"}</span>
              {cloudSyncEnabled ? (
                <Button size="sm" variant="ghost" onClick={disableCloudSync}>
                  Turn Off
                </Button>
              ) : (
                <Button size="sm" onClick={() => enableCloudSync(true)}>
                  Merge &amp; Turn On
                </Button>
              )}
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Sparkles className="h-4 w-4 text-[#E50936]" /> Viewing Statistics
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Saved titles", value: viewingStats.savedTitles },
                { label: "Movies watched", value: viewingStats.moviesWatched },
                { label: "Episodes watched", value: viewingStats.episodesWatched },
                { label: "In progress", value: viewingStats.titlesInProgress }
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-white/10 bg-[#181B25] p-3">
                  <p className="font-display text-xl font-extrabold text-white">{stat.value}</p>
                  <p className="mt-0.5 text-[10px] leading-tight text-[#A1A1AA]">{stat.label}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-[#A1A1AA]">Titles with watched content: <strong className="text-white">{viewingStats.titlesWithWatchedContent}</strong></span>
              {viewingStats.mostCommonType && (
                <span className="text-[#A1A1AA]">Most common type: <strong className="text-white">{viewingStats.mostCommonType}</strong></span>
              )}
            </div>
            {profileBadges.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {profileBadges.map((badge) => <Badge key={badge} tone="gold">{badge}</Badge>)}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-[#71717A]">
              Based on retained progress and bookmarks, not lifetime analytics. Up to 80 progress records are kept; partial titles are not marked complete.
            </p>
          </Card>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Bell className="h-4 w-4 text-[#E50936]" /> Push Notifications (FCM)
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Register this device for push. Per-category in-app and push choices are managed below.
            </p>
            <Button type="button" size="sm" variant="secondary" disabled={pushBusy} onClick={handleRegisterPush}>
              <Bell className="h-3.5 w-3.5" />
              {isVapidConfigured() ? "Enable Push on This Device" : "Push Unavailable (VAPID key not set)"}
            </Button>
          </Card>

          <Card className="space-y-4">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Bell className="h-4 w-4 text-[#E50936]" /> Notification Preferences
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                Choose in-app inbox and push delivery per category. Push also requires permission, a registered push-enabled device, and provider configuration.
              </p>
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-[#71717A]">
                  <tr>
                    <th className="pb-2 font-semibold">Category</th>
                    <th className="pb-2 text-center font-semibold">In-app</th>
                    <th className="pb-2 text-center font-semibold">Push</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {NOTIFICATION_CATEGORIES.map((category) => (
                    <tr key={category}>
                      <td className="min-w-0 py-3 pr-3">
                        <p className="font-semibold text-white">{NOTIFICATION_CATEGORY_LABELS[category].label}</p>
                        <p className="mt-0.5 text-[10px] leading-relaxed text-[#71717A]">{NOTIFICATION_CATEGORY_LABELS[category].description}</p>
                      </td>
                      <td className="py-3 text-center">
                        <input
                          type="checkbox"
                          checked={notificationPreferences[category].inApp}
                          onChange={(e) => setNotificationChannel(category, "inApp", e.target.checked)}
                          aria-label={`${NOTIFICATION_CATEGORY_LABELS[category].label} in-app notifications`}
                          className="h-4 w-4 accent-[#E50936]"
                        />
                      </td>
                      <td className="py-3 text-center">
                        <input
                          type="checkbox"
                          checked={notificationPreferences[category].push}
                          onChange={(e) => setNotificationChannel(category, "push", e.target.checked)}
                          aria-label={`${NOTIFICATION_CATEGORY_LABELS[category].label} push notifications`}
                          className="h-4 w-4 accent-[#E50936]"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <aside className="space-y-6">
          <div className="vip-gold-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FBBF24]">
                <Crown className="h-4 w-4" /> Membership
              </span>
              <Badge tone={isVip ? "gold" : "default"}>{vip?.membershipType || "FREE"}</Badge>
            </div>
            <div className="text-sm font-bold text-white">
              {vip?.activeMembership?.planName || (isVip ? "NovaFilm VIP" : "Free Tier")}
            </div>
            <div className="text-xs text-[#A1A1AA]">
              {isVip && vip?.remainingDays
                ? `${vip.remainingDays} days remaining`
                : "Upgrade to unlock VIP-only movies, series, and themes."}
            </div>
            <Link href="/vip" className="block">
              <Button size="sm" variant="gold" className="w-full">
                {isVip ? "Manage VIP" : "Upgrade to VIP"}
              </Button>
            </Link>
          </div>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <BellRing className="h-4 w-4 text-[#E50936]" /> Followed Series
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Manage series you follow and review the latest new-episode checks.
            </p>
            <Link href="/following" className="block">
              <Button size="sm" variant="secondary" className="w-full">
                Manage Followed Series
              </Button>
            </Link>
          </Card>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <MessageSquare className="h-4 w-4 text-[#E50936]" /> Requests &amp; Reports
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Track title requests and broken-stream reports, including admin notes.
            </p>
            <Link href="/requests" className="block">
              <Button size="sm" variant="secondary" className="w-full">
                View My Requests
              </Button>
            </Link>
          </Card>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Bell className="h-4 w-4 text-[#E50936]" /> Notification Inbox
            </h2>
            <Link href="/notifications" className="block">
              <Button size="sm" variant="secondary" className="w-full">
                Open Inbox {unreadCount > 0 ? `(${unreadCount} unread)` : ""}
              </Button>
            </Link>
          </Card>

          <Card className="space-y-2">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Shield className="h-4 w-4 text-[#A1A1AA]" /> Firebase UID
            </h2>
            <code className="block break-all rounded-xl bg-[#08090D] p-2.5 text-[11px] text-[#A1A1AA]">
              {user.uid}
            </code>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard?.writeText(user.uid);
                  toast.success("UID copied");
                } catch {
                  toast.error("Clipboard copy unavailable.");
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" /> Copy UID
            </Button>
          </Card>

          {devices.length > 0 && (
            <Card className="space-y-2.5">
              <h2 className="font-display text-sm font-bold text-white">Registered Push Devices ({devices.length})</h2>
              <div className="space-y-2">
                {devices.map((d) => (
                  <div key={d.installationId} className="flex items-center justify-between gap-2 rounded-xl bg-[#181B25] p-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-semibold uppercase text-white">{d.platform || "web"}</div>
                      <div className="truncate font-mono text-[10px] text-[#71717A]">{d.installationId}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const r = await authFetch(`/api/user/devices/${encodeURIComponent(d.installationId)}`, {
                          method: "DELETE"
                        }).catch(() => null);
                        if (r?.ok) {
                          setDevices((prev) => prev.filter((x) => x.installationId !== d.installationId));
                          toast.success("Device removed");
                        } else {
                          toast.error("Could not remove device.");
                        }
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
