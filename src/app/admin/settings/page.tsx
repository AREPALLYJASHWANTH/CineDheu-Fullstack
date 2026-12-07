"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Eye, RefreshCw, Save, Shield, Wrench } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, Modal } from "@/components/shared/ui";
import { MaintenanceScreen } from "@/components/shared/maintenance-screen";
import { toast } from "sonner";

function toLocalDateTimeValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminSettingsPage() {
  const { authFetch, refreshSessionAndVip } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [adminConfigured, setAdminConfigured] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const [form, setForm] = useState({
    appName: "NovaFilm",
    supportEmail: "",
    banner: "",
    maintenanceMode: false,
    maintenanceHeadline: "Scheduled Maintenance",
    maintenanceMessage:
      "NovaFilm is undergoing scheduled maintenance to improve streaming reliability. Please check back shortly.",
    maintenanceStatusNote: "",
    expectedReopenLocal: "",
    defaultQuality: "auto" as "auto" | "4K" | "1080p" | "720p" | "480p",
    defaultAutoplayNext: true,
    allowedDownloadHostsText: "",
    featureFlags: {
      guestBrowsing: true,
      reviewsEnabled: true,
      aiEnabled: true,
      downloadsEnabled: true,
      requireEmailVerification: false,
      vipSubscriptionsEnabled: true,
      googleSignInEnabled: true
    },
    promoBanner: {
      enabled: false,
      eyebrow: "Spotlight",
      title: "",
      subtitle: "",
      ctaLabel: "Explore Now",
      ctaHref: "/vip",
      imageUrl: ""
    }
  });

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/settings", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load settings.");
      setAdminConfigured(Boolean(json.firebaseAdminConfigured));
      const s = json.settings || {};
      const reopenIso = toLocalDateTimeValue(s.expectedReopenAt);
      setForm({
        appName: s.appName || "NovaFilm",
        supportEmail: s.supportEmail || "",
        banner: s.banner || "",
        maintenanceMode: Boolean(s.maintenanceMode),
        maintenanceHeadline: s.maintenanceHeadline || "Scheduled Maintenance",
        maintenanceMessage: s.maintenanceMessage || "",
        maintenanceStatusNote: s.maintenanceStatusNote || "",
        expectedReopenLocal: reopenIso,
        defaultQuality: s.defaultQuality || "auto",
        defaultAutoplayNext: s.defaultAutoplayNext !== false,
        allowedDownloadHostsText: (s.allowedDownloadHosts || []).join("\n"),
        featureFlags: {
          guestBrowsing: s.featureFlags?.guestBrowsing !== false,
          reviewsEnabled: s.featureFlags?.reviewsEnabled !== false,
          aiEnabled: s.featureFlags?.aiEnabled !== false,
          downloadsEnabled: s.featureFlags?.downloadsEnabled !== false,
          requireEmailVerification: Boolean(s.featureFlags?.requireEmailVerification),
          vipSubscriptionsEnabled: s.featureFlags?.vipSubscriptionsEnabled !== false,
          googleSignInEnabled: s.featureFlags?.googleSignInEnabled !== false
        },
        promoBanner: {
          enabled: Boolean(s.promoBanner?.enabled),
          eyebrow: s.promoBanner?.eyebrow || "Spotlight",
          title: s.promoBanner?.title || "",
          subtitle: s.promoBanner?.subtitle || "",
          ctaLabel: s.promoBanner?.ctaLabel || "Explore Now",
          ctaHref: s.promoBanner?.ctaHref || "/vip",
          imageUrl: s.promoBanner?.imageUrl || ""
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const allowedDownloadHosts = form.allowedDownloadHostsText
        .split("\n")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);

      const expectedReopenAt = form.expectedReopenLocal
        ? new Date(form.expectedReopenLocal).toISOString()
        : null;

      const res = await authFetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appName: form.appName.trim(),
          supportEmail: form.supportEmail.trim(),
          banner: form.banner.trim(),
          maintenanceMode: form.maintenanceMode,
          maintenanceHeadline: form.maintenanceHeadline.trim(),
          maintenanceMessage: form.maintenanceMessage.trim(),
          maintenanceStatusNote: form.maintenanceStatusNote.trim(),
          expectedReopenAt,
          defaultQuality: form.defaultQuality,
          defaultAutoplayNext: form.defaultAutoplayNext,
          allowedDownloadHosts,
          featureFlags: form.featureFlags,
          promoBanner: form.promoBanner
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to save settings.");
      toast.success("System settings saved and cached config invalidated.");
      await refreshSessionAndVip();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Settings error" message={error} onRetry={load} />;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">
            System Settings &amp; Maintenance Mode
          </h1>
          <p className="text-xs text-[#A1A1AA]">
            Controls public maintenance enforcement, guest browsing, playback defaults, and download allowlist.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={adminConfigured ? "green" : "orange"}>
            Firebase Admin SDK: {adminConfigured ? "Configured" : "Not Configured"}
          </Badge>
          <Button size="sm" variant="secondary" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" disabled={saving} onClick={save}>
            <Save className="h-3.5 w-3.5" /> Save Settings
          </Button>
        </div>
      </div>

      {/* Maintenance Mode Panel */}
      <Card
        className={`space-y-4 ${
          form.maintenanceMode ? "border-[#EF4444]/40 bg-[#EF4444]/5" : "border-white/10"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wrench className={`h-5 w-5 ${form.maintenanceMode ? "text-[#FCA5A5]" : "text-[#E50936]"}`} />
            <div>
              <h2 className="text-base font-bold text-white">App-Wide Maintenance Mode</h2>
              <p className="text-xs text-[#A1A1AA]">
                Blocks User Panel, stream/API calls (503 MAINTENANCE_MODE), and new checkouts while keeping `/admin` and `/login` accessible for admins.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button size="sm" variant="secondary" onClick={() => setPreviewOpen(true)}>
              <Eye className="h-3.5 w-3.5" /> Preview Screen
            </Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs font-bold text-white">
              <input
                type="checkbox"
                checked={form.maintenanceMode}
                onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
              />
              {form.maintenanceMode ? "ENABLED" : "Disabled"}
            </label>
          </div>
        </div>

        {form.maintenanceMode && (
          <div className="flex items-center gap-2 rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Maintenance Mode is active when saved. Non-admin traffic receives HTTP 503 on protected User Panel routes.
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Headline</label>
            <input
              type="text"
              value={form.maintenanceHeadline}
              onChange={(e) => setForm({ ...form, maintenanceHeadline: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Expected Reopen Time (Local)</label>
            <input
              type="datetime-local"
              value={form.expectedReopenLocal}
              onChange={(e) => setForm({ ...form, expectedReopenLocal: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Maintenance Message</label>
          <textarea
            rows={2}
            value={form.maintenanceMessage}
            onChange={(e) => setForm({ ...form, maintenanceMessage: e.target.value })}
            className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Status Note (Optional)</label>
          <input
            type="text"
            value={form.maintenanceStatusNote}
            onChange={(e) => setForm({ ...form, maintenanceStatusNote: e.target.value })}
            placeholder="e.g., Upgrading stream worker cache"
            className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
          />
        </div>
      </Card>

      {/* General & Feature Flags */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-base font-bold text-white">App Branding &amp; Playback Defaults</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">App Name</label>
              <input
                type="text"
                value={form.appName}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Support Email</label>
              <input
                type="email"
                value={form.supportEmail}
                onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                placeholder="support@novafilm.app"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Top Announcement Banner</label>
            <input
              type="text"
              value={form.banner}
              onChange={(e) => setForm({ ...form, banner: e.target.value })}
              placeholder="Optional slim banner shown across User Panel"
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Default Video Quality</label>
              <select
                value={form.defaultQuality}
                onChange={(e) => setForm({ ...form, defaultQuality: e.target.value as any })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="auto">Auto</option>
                <option value="4K">4K</option>
                <option value="1080p">1080p</option>
                <option value="720p">720p</option>
                <option value="480p">480p</option>
              </select>
            </div>
            <label className="flex items-end pb-2 text-xs text-white">
              <span className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.defaultAutoplayNext}
                  onChange={(e) => setForm({ ...form, defaultAutoplayNext: e.target.checked })}
                />
                Default Autoplay Next Episode
              </span>
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
              Allowlisted HTTPS Download Hosts (one hostname per line)
            </label>
            <textarea
              rows={4}
              value={form.allowedDownloadHostsText}
              onChange={(e) => setForm({ ...form, allowedDownloadHostsText: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-white outline-none"
            />
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <Shield className="h-4 w-4 text-[#E50936]" /> Feature Flags
          </h2>
          <div className="space-y-2.5">
            {(
              [
                ["guestBrowsing", "Allow Guest Browsing & Anonymous Catalogue Discovery"],
                ["vipSubscriptionsEnabled", "Enable Public VIP Membership & Checkout UI"],
                ["reviewsEnabled", "Enable Community Reviews Submission"],
                ["aiEnabled", "Enable Dheu AI Assistant"],
                ["downloadsEnabled", "Enable Download Links & Offline Option UI"],
                ["googleSignInEnabled", "Enable Google Sign-In Button"],
                ["requireEmailVerification", "Require Verified Email Before Reviews"]
              ] as Array<[keyof typeof form.featureFlags, string]>
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0A0A0D] px-3.5 py-2.5 text-xs text-white"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={form.featureFlags[key]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      featureFlags: { ...form.featureFlags, [key]: e.target.checked }
                    })
                  }
                />
              </label>
            ))}
          </div>

          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Home Promo / Spotlight Banner</h3>
              <label className="inline-flex items-center gap-2 text-xs text-white">
                <input
                  type="checkbox"
                  checked={form.promoBanner.enabled}
                  onChange={(e) =>
                    setForm({ ...form, promoBanner: { ...form.promoBanner, enabled: e.target.checked } })
                  }
                />
                Show on Home
              </label>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Eyebrow (e.g., Weekend Offer)"
                value={form.promoBanner.eyebrow}
                onChange={(e) =>
                  setForm({ ...form, promoBanner: { ...form.promoBanner, eyebrow: e.target.value } })
                }
                className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
              <input
                type="text"
                placeholder="Banner Title"
                value={form.promoBanner.title}
                onChange={(e) =>
                  setForm({ ...form, promoBanner: { ...form.promoBanner, title: e.target.value } })
                }
                className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
              <input
                type="text"
                placeholder="CTA Label (e.g., Get VIP)"
                value={form.promoBanner.ctaLabel}
                onChange={(e) =>
                  setForm({ ...form, promoBanner: { ...form.promoBanner, ctaLabel: e.target.value } })
                }
                className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
              <input
                type="text"
                placeholder="CTA Route (e.g., /vip or /browse)"
                value={form.promoBanner.ctaHref}
                onChange={(e) =>
                  setForm({ ...form, promoBanner: { ...form.promoBanner, ctaHref: e.target.value } })
                }
                className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <input
              type="text"
              placeholder="Subtitle / Description"
              value={form.promoBanner.subtitle}
              onChange={(e) =>
                setForm({ ...form, promoBanner: { ...form.promoBanner, subtitle: e.target.value } })
              }
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="url"
              placeholder="Optional Background Artwork HTTPS URL"
              value={form.promoBanner.imageUrl}
              onChange={(e) =>
                setForm({ ...form, promoBanner: { ...form.promoBanner, imageUrl: e.target.value } })
              }
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </Card>
      </div>

      {/* Maintenance Screen Live Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Maintenance Screen Live Preview"
        maxWidth="max-w-2xl"
      >
        <div className="overflow-hidden rounded-2xl border border-white/15">
          <MaintenanceScreen
            appName={form.appName}
            headline={form.maintenanceHeadline}
            message={form.maintenanceMessage}
            statusNote={form.maintenanceStatusNote}
            expectedReopenAt={
              form.expectedReopenLocal ? new Date(form.expectedReopenLocal).toISOString() : null
            }
            supportEmail={form.supportEmail}
            isAdminPreview
          />
        </div>
      </Modal>
    </div>
  );
}
