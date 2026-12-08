"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Smartphone,
  XCircle
} from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, Modal } from "@/components/shared/ui";
import { toast } from "sonner";

type BroadcastItem = {
  id: string;
  title: string;
  message: string;
  type: "app_update" | "maintenance" | "announcement" | "security_notice" | "vip_benefits_announced";
  version: string;
  channel: "" | "stable" | "beta";
  downloadUrl: string;
  releaseNotes: string;
  link: string;
  audience: "all_active_users" | "vip_members" | "free_members";
  status: string;
  targetCount: number;
  inboxCount: number;
  fcmAccepted: number;
  fcmFailed: number;
  invalidTokensRemoved: number;
  scheduledFor: string | null;
  createdAt: string | null;
  publishedAt: string | null;
  cancelledAt: string | null;
};

type DeliverySummary = {
  id: string;
  title: string;
  status: string;
  audience: string;
  targetCount: number;
  inboxCount: number;
  fcmAccepted: number;
  fcmFailed: number;
  invalidTokensRemoved: number;
  confirmedReadCount: number;
  deliveryNote?: string;
  createdAt: string | null;
  publishedAt: string | null;
};

function AdminBroadcastsInner() {
  const searchParams = useSearchParams();
  const { authFetch } = useAuth();
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [deliveryModal, setDeliveryModal] = useState<DeliverySummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [minSchedule, setMinSchedule] = useState("");

  const [form, setForm] = useState({
    title: "",
    message: "",
    type: "announcement" as BroadcastItem["type"],
    audience: "all_active_users" as BroadcastItem["audience"],
    version: "",
    channel: "" as BroadcastItem["channel"],
    downloadUrl: "",
    releaseNotes: "",
    link: "",
    scheduledForLocal: ""
  });

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/broadcasts", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load broadcasts.");
      setBroadcasts(json.broadcasts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load broadcasts.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const next = new Date(Date.now() + 60_000);
    next.setMinutes(next.getMinutes() - next.getTimezoneOffset());
    setMinSchedule(next.toISOString().slice(0, 16));
  }, []);

  useEffect(() => {
    const t = searchParams.get("title");
    const ver = searchParams.get("version");
    const ch = searchParams.get("channel");
    const dl = searchParams.get("downloadUrl");
    if (t || ver || dl) {
      setForm((prev) => ({
        ...prev,
        type: "app_update",
        title: t || prev.title,
        version: ver || prev.version,
        channel: ch === "stable" || ch === "beta" ? ch : prev.channel,
        downloadUrl: dl || prev.downloadUrl,
        message: prev.message || (ver ? `NovaFilm ${ver} is now available with performance and stability improvements.` : prev.message)
      }));
      setComposerOpen(true);
    }
  }, [searchParams]);

  const createBroadcast = async (publishImmediately: boolean) => {
    if (!form.title.trim() || !form.message.trim()) {
      toast.error("Title and message are required.");
      return;
    }
    if (!publishImmediately && form.scheduledForLocal && new Date(form.scheduledForLocal).getTime() <= Date.now()) {
      toast.error("Choose a future schedule time, or clear it to save a draft.");
      return;
    }
    setSubmitting(true);
    try {
      const scheduledIso =
        !publishImmediately && form.scheduledForLocal
          ? new Date(form.scheduledForLocal).toISOString()
          : null;
      const idempotencyKey = `web_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const res = await authFetch("/api/admin/broadcasts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          message: form.message.trim(),
          type: form.type,
          audience: form.audience,
          version: form.version.trim(),
          channel: form.channel,
          downloadUrl: form.downloadUrl.trim(),
          releaseNotes: form.releaseNotes.trim(),
          link: form.link.trim(),
          scheduledFor: scheduledIso,
          publishImmediately,
          idempotencyKey
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to create broadcast.");

      if (publishImmediately) {
        toast.success(
          `Broadcast published (Inbox: ${json.inboxCount ?? 0}, FCM accepted: ${json.fcmAccepted ?? 0})`
        );
      } else {
        toast.success(scheduledIso ? "Broadcast scheduled." : "Broadcast saved as draft.");
      }
      setComposerOpen(false);
      setForm({
        title: "",
        message: "",
        type: "announcement",
        audience: "all_active_users",
        version: "",
        channel: "",
        downloadUrl: "",
        releaseNotes: "",
        link: "",
        scheduledForLocal: ""
      });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submit failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const publishExisting = async (id: string) => {
    setBusyId(id);
    try {
      const res = await authFetch(`/api/admin/broadcasts/${encodeURIComponent(id)}/publish`, {
        method: "POST"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Publish failed.");
      toast.success(
        `Fan-out complete (${json.status}): Inbox ${json.inboxCount ?? 0}, FCM accepted ${json.fcmAccepted ?? 0}`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Publish error.");
    } finally {
      setBusyId(null);
    }
  };

  const cancelScheduled = async (id: string) => {
    setBusyId(id);
    try {
      const res = await authFetch(`/api/admin/broadcasts/${encodeURIComponent(id)}/cancel`, {
        method: "POST"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Cancel failed.");
      toast.success("Broadcast cancelled.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cancel failed.");
    } finally {
      setBusyId(null);
    }
  };

  const inspectDelivery = async (id: string) => {
    setBusyId(id);
    try {
      const res = await authFetch(`/api/admin/broadcasts/${encodeURIComponent(id)}/delivery`, {
        cache: "no-store"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to fetch delivery metrics.");
      setDeliveryModal(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delivery lookup failed.");
    } finally {
      setBusyId(null);
    }
  };

  const statusTone = (status: string) => {
    if (status === "sent") return "green" as const;
    if (status === "partial" || status === "scheduled" || status === "publishing") return "orange" as const;
    if (status === "failed" || status === "cancelled") return "red" as const;
    return "default" as const;
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Broadcasts error" message={error} onRetry={load} />;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Broadcast Notifications &amp; App Updates
          </h1>
          <p className="text-xs text-[#A1A1AA]">
            Idempotent inbox fan-out + FCM push dispatch. Download URLs strictly require HTTPS and admin-allowlisted hosts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setComposerOpen(true)}>
            <Plus className="h-4 w-4" /> New Broadcast
          </Button>
        </div>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
          <span>{broadcasts.length} broadcast record(s)</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#FCD34D]">
            <ShieldAlert className="h-3.5 w-3.5" />
            Note: FCM counts measure broker acceptance per registered device token, not OS/device delivery receipts; read confirmations track user-opened inbox items.
          </span>
        </div>

        <div className="space-y-3">
          {broadcasts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-[#A1A1AA]">
              No broadcasts created yet. Click &ldquo;New Broadcast&rdquo; to compose an announcement or release alert.
            </div>
          ) : (
            broadcasts.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-[#0A0A0D] p-4 lg:flex-row lg:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={statusTone(b.status)}>{b.status}</Badge>
                    <Badge tone={b.type === "vip_benefits_announced" ? "gold" : "primary"}>{b.type}</Badge>
                    <Badge>{b.audience}</Badge>
                    {b.version ? <Badge tone="green">v{b.version} {b.channel}</Badge> : null}
                  </div>
                  <h3 className="break-words text-base font-bold text-white">{b.title}</h3>
                  <p className="break-words text-xs leading-relaxed text-[#A1A1AA]">{b.message}</p>
                  {b.downloadUrl ? (
                    <p className="truncate text-[11px] text-[#60A5FA]">Download: {b.downloadUrl}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-[#71717A]">
                    <span>Targets: {b.targetCount}</span>
                    <span>Inbox written: {b.inboxCount}</span>
                    <span>FCM accepted: {b.fcmAccepted}</span>
                    <span>FCM failed: {b.fcmFailed}</span>
                    {b.invalidTokensRemoved > 0 ? (
                      <span className="text-[#FCD34D]">Pruned stale tokens: {b.invalidTokensRemoved}</span>
                    ) : null}
                    {b.scheduledFor ? <span>Scheduled: {new Date(b.scheduledFor).toLocaleString()}</span> : null}
                    {b.status === "scheduled" && b.scheduledFor ? (
                      <span className="text-[#FCD34D]">Auto-publishes within 5 min</span>
                    ) : null}
                    {b.publishedAt ? <span>Published: {new Date(b.publishedAt).toLocaleString()}</span> : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(b.status === "draft" || b.status === "scheduled" || b.status === "partial" || b.status === "failed") && (
                    <Button
                      size="sm"
                      disabled={busyId === b.id}
                      onClick={() => publishExisting(b.id)}
                    >
                      {b.status === "partial" || b.status === "failed" ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" /> Retry Fan-out
                        </>
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" /> Publish Now
                        </>
                      )}
                    </Button>
                  )}
                  {(b.status === "draft" || b.status === "scheduled") && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === b.id}
                      onClick={() => cancelScheduled(b.id)}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === b.id}
                    onClick={() => inspectDelivery(b.id)}
                  >
                    <Eye className="h-3.5 w-3.5" /> Delivery
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Broadcast Composer Modal */}
      <Modal
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="Compose Broadcast"
        subtitle="Create a draft, schedule for later, or publish immediately to user inbox & push tokens."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-[#0A0A0D] p-2.5">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-[#71717A]">Quick Templates:</span>
            {[
              {
                label: "VIP Promo",
                patch: {
                  type: "vip_benefits_announced" as const,
                  audience: "free_members" as const,
                  title: "Unlock NovaFilm VIP in INR",
                  message: "Stream exclusive movies, series, and unlock dark-gold themes starting at ₹99 via UPI.",
                  link: "/vip"
                }
              },
              {
                label: "New Drops",
                patch: {
                  type: "announcement" as const,
                  audience: "all_active_users" as const,
                  title: "New 4K Movies & Series Added!",
                  message: "Fresh releases in Hindi, Bangla, and English are now live. Tap to start watching.",
                  link: "/browse"
                }
              },
              {
                label: "Maintenance Alert",
                patch: {
                  type: "maintenance" as const,
                  audience: "all_active_users" as const,
                  title: "Scheduled Maintenance Window",
                  message: "NovaFilm servers will undergo a brief upgrade tonight for faster streaming speeds.",
                  link: "/"
                }
              }
            ].map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, ...tpl.patch }))}
                className="rounded-lg border border-white/15 bg-[#181B25] px-2.5 py-1 text-[11px] font-semibold text-[#D4D4D8] hover:border-[#E50936] hover:text-white"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Type</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as BroadcastItem["type"] })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#E50936]"
              >
                <option value="announcement">Announcement</option>
                <option value="app_update">App Update</option>
                <option value="maintenance">Maintenance Notice</option>
                <option value="security_notice">Security Notice</option>
                <option value="vip_benefits_announced">VIP Benefits Announced</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Target Audience</label>
              <select
                value={form.audience}
                onChange={(e) =>
                  setForm({ ...form, audience: e.target.value as BroadcastItem["audience"] })
                }
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#E50936]"
              >
                <option value="all_active_users">All Active Users</option>
                <option value="vip_members">VIP Members Only</option>
                <option value="free_members">Free Members Only</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Title</label>
            <input
              type="text"
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g., NovaFilm v1.1.0 Update Available"
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#E50936]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Message</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              placeholder="Concise message shown in push tray and user notifications inbox..."
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#E50936]"
            />
          </div>

          {form.type === "app_update" && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Version</label>
                  <input
                    type="text"
                    value={form.version}
                    onChange={(e) => setForm({ ...form, version: e.target.value })}
                    placeholder="1.0.7"
                    className="w-full rounded-xl border border-white/15 bg-[#11131A] px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Channel</label>
                  <select
                    value={form.channel}
                    onChange={(e) =>
                      setForm({ ...form, channel: e.target.value as BroadcastItem["channel"] })
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#11131A] px-3 py-2 text-sm text-white outline-none"
                  >
                    <option value="">Default</option>
                    <option value="stable">Stable</option>
                    <option value="beta">Beta</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                  HTTPS Download URL (Must match Settings allowlist)
                </label>
                <input
                  type="url"
                  value={form.downloadUrl}
                  onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })}
                  placeholder="https://github.com/code9xrs-hub/CineDheu/releases/latest"
                  className="w-full rounded-xl border border-white/15 bg-[#11131A] px-3 py-2 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Release Notes</label>
                <textarea
                  rows={2}
                  value={form.releaseNotes}
                  onChange={(e) => setForm({ ...form, releaseNotes: e.target.value })}
                  placeholder="Bug fixes, subtitle synchronization, player stability..."
                  className="w-full rounded-xl border border-white/15 bg-[#11131A] px-3 py-2 text-sm text-white outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                Optional Action Route / URL
              </label>
              <input
                type="text"
                value={form.link}
                onChange={(e) => setForm({ ...form, link: e.target.value })}
                placeholder="/vip or /browse"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                Optional Schedule Time (Local)
              </label>
              <input
                type="datetime-local"
                value={form.scheduledForLocal}
                min={minSchedule || undefined}
                onChange={(e) => setForm({ ...form, scheduledForLocal: e.target.value })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              />
              <p className="mt-1 text-[11px] text-[#71717A]">
                Scheduled broadcasts publish automatically within 5 minutes of this time. Leave empty to save a draft.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
            <Button size="sm" variant="secondary" onClick={() => setPreviewOpen(true)}>
              <Smartphone className="h-3.5 w-3.5" /> Live Preview
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={submitting}
                onClick={() => createBroadcast(false)}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                {form.scheduledForLocal ? "Schedule" : "Save Draft"}
              </Button>
              <Button size="sm" disabled={submitting} onClick={() => createBroadcast(true)}>
                <Send className="h-3.5 w-3.5" /> Publish Now
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Live Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Push & Inbox Notification Preview"
        subtitle={`Target audience: ${form.audience}`}
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/15 bg-[#0A0A0D] p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Bell className="h-3.5 w-3.5 text-[#E50936]" /> NovaFilm • Just now
              </span>
              <Badge tone="primary">{form.type}</Badge>
            </div>
            <p className="text-sm font-bold text-white">{form.title || "(Untitled notification)"}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
              {form.message || "(Notification body text will appear here)"}
            </p>
          </div>
          <Button variant="secondary" className="w-full" onClick={() => setPreviewOpen(false)}>
            Close Preview
          </Button>
        </div>
      </Modal>

      {/* Delivery Summary Modal */}
      <Modal
        open={Boolean(deliveryModal)}
        onClose={() => setDeliveryModal(null)}
        title={deliveryModal ? `Delivery Report: ${deliveryModal.title}` : "Delivery Report"}
        subtitle={deliveryModal ? `Status: ${deliveryModal.status} • Audience: ${deliveryModal.audience}` : undefined}
      >
        {deliveryModal && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
                <p className="text-xs text-[#A1A1AA]">Target Users</p>
                <p className="text-xl font-extrabold text-white">{deliveryModal.targetCount}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
                <p className="text-xs text-[#A1A1AA]">In-App Inbox Created</p>
                <p className="text-xl font-extrabold text-[#6EE7B7]">{deliveryModal.inboxCount}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
                <p className="text-xs text-[#A1A1AA]">FCM Broker Accepted</p>
                <p className="text-xl font-extrabold text-[#60A5FA]">{deliveryModal.fcmAccepted}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
                <p className="text-xs text-[#A1A1AA]">Confirmed Reads</p>
                <p className="text-xl font-extrabold text-[#FBBF24]">{deliveryModal.confirmedReadCount}</p>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3 text-xs text-[#A1A1AA]">
              <p className="flex items-center gap-1.5 font-semibold text-white">
                <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
                Failed Sends: {deliveryModal.fcmFailed} • Invalid Tokens Pruned:{" "}
                {deliveryModal.invalidTokensRemoved}
              </p>
              {deliveryModal.deliveryNote ? <p className="mt-1">{deliveryModal.deliveryNote}</p> : null}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function AdminBroadcastsPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />}>
      <AdminBroadcastsInner />
    </Suspense>
  );
}
