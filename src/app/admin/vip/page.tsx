"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Ticket,
  Trash2,
  UserCheck,
  UserX
} from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, Modal, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

type TabKey = "overview" | "members" | "plans" | "codes" | "gateways" | "payments" | "audit";

export default function AdminVipPage() {
  const { authFetch } = useAuth();
  const [tab, setTab] = useState<TabKey>("overview");
  const [overview, setOverview] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [redeemCodes, setRedeemCodes] = useState<any[]>([]);
  const [gatewaysData, setGatewaysData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [busy, setBusy] = useState(false);

  // Plan form modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [planForm, setPlanForm] = useState({
    planId: "",
    name: "",
    description: "",
    price: 299,
    currency: "INR",
    durationDays: 30,
    preset: "30_days",
    isActive: true,
    vipOnlyMovies: true,
    vipOnlySeriesAndEpisodes: true,
    vipOnlyCategories: true,
    adFreeExperience: true,
    premiumPlayerFeatures: true,
    exclusiveProfileThemes: true,
    vipBadge: true,
    priorityFeatureAccess: true,
    customBenefitsText: "VIP-Only Movies & Series\nAd-Free Streaming\nVIP Profile Badge"
  });

  // Redeem Code create modal
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [codeForm, setCodeForm] = useState({
    code: "",
    durationDays: 30,
    maxUses: 1,
    expiresLocal: "",
    planName: "VIP Redeem Pass",
    notes: ""
  });

  // Gateway form state
  const [zapKeyInput, setZapKeyInput] = useState("");
  const [zapWebhookSecretInput, setZapWebhookSecretInput] = useState("");
  const [zapEnabled, setZapEnabled] = useState(true);
  const [stripeKeyInput, setStripeKeyInput] = useState("");
  const [stripeWebhookInput, setStripeWebhookInput] = useState("");
  const [stripeEnabled, setStripeEnabled] = useState(true);

  // Member manage modal
  const [selectedMember, setSelectedMember] = useState<any | null>(null);
  const [memberAction, setMemberAction] = useState<
    "grant" | "extend" | "suspend" | "restore" | "revoke" | "change_plan" | "update_notes"
  >("grant");
  const [actionPlanId, setActionPlanId] = useState("vip_30_days");
  const [actionDays, setActionDays] = useState(30);
  const [actionNotes, setActionNotes] = useState("");
  const [directGrantUid, setDirectGrantUid] = useState("");

  const loadAll = async () => {
    setLoading(true);
    setError("");
    try {
      const [ovRes, plRes, memRes, payRes, audRes, codRes, gwRes] = await Promise.all([
        authFetch("/api/admin/vip/overview", { cache: "no-store" }),
        authFetch("/api/admin/vip/plans", { cache: "no-store" }),
        authFetch(
          `/api/admin/vip/members?q=${encodeURIComponent(memberSearch)}&status=${encodeURIComponent(statusFilter)}`,
          { cache: "no-store" }
        ),
        authFetch("/api/admin/vip/payments", { cache: "no-store" }),
        authFetch("/api/admin/audit?scope=vip", { cache: "no-store" }),
        authFetch("/api/admin/vip/redeem-codes", { cache: "no-store" }),
        authFetch("/api/admin/vip/gateways", { cache: "no-store" })
      ]);

      const [ovJson, plJson, memJson, payJson, audJson, codJson, gwJson] = await Promise.all([
        ovRes.json(),
        plRes.json(),
        memRes.json(),
        payRes.json(),
        audRes.json(),
        codRes.json(),
        gwRes.json()
      ]);

      if (!ovRes.ok) throw new Error(ovJson?.error?.message || "Failed to load VIP overview.");
      setOverview(ovJson);
      setPlans(plJson.plans || []);
      if (plJson.plans?.[0]?.planId) setActionPlanId(plJson.plans[0].planId);
      setMembers(memJson.members || []);
      setPayments(payJson.payments || []);
      setAuditLogs(audJson.logs || []);
      setRedeemCodes(codJson.codes || []);
      setGatewaysData(gwJson);
      if (gwJson?.gateways?.zapupi) {
        setZapEnabled(gwJson.gateways.zapupi.configured ? gwJson.gateways.zapupi.enabled !== false : true);
      }
      if (gwJson?.gateways?.stripe) {
        setStripeEnabled(gwJson.gateways.stripe.configured ? gwJson.gateways.stripe.enabled !== false : true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load VIP console.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seedDefaultPlans = async () => {
    setBusy(true);
    try {
      const res = await authFetch("/api/admin/vip/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seedDefaults: true })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to seed plans.");
      toast.success(`Seeded ${json.seeded || 0} default INR VIP plans.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  };

  const savePlan = async () => {
    setBusy(true);
    try {
      const customBenefits = planForm.customBenefitsText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await authFetch("/api/admin/vip/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: planForm.planId.trim() || undefined,
          name: planForm.name.trim(),
          description: planForm.description.trim(),
          price: Number(planForm.price),
          currency: (planForm.currency || "INR").trim().toUpperCase(),
          durationDays: Number(planForm.durationDays),
          preset: planForm.preset,
          isActive: planForm.isActive,
          benefits: {
            vipOnlyMovies: planForm.vipOnlyMovies,
            vipOnlySeriesAndEpisodes: planForm.vipOnlySeriesAndEpisodes,
            vipOnlyCategories: planForm.vipOnlyCategories,
            adFreeExperience: planForm.adFreeExperience,
            premiumPlayerFeatures: planForm.premiumPlayerFeatures,
            exclusiveProfileThemes: planForm.exclusiveProfileThemes,
            vipBadge: planForm.vipBadge,
            priorityFeatureAccess: planForm.priorityFeatureAccess,
            customBenefits
          }
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Plan save failed.");
      toast.success(`Plan '${planForm.name}' saved.`);
      setPlanModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  };

  const togglePlanActive = async (p: any) => {
    setBusy(true);
    try {
      const res = await authFetch("/api/admin/vip/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: p.planId,
          name: p.name,
          description: p.description,
          price: p.price,
          currency: p.currency || "INR",
          durationDays: p.durationDays,
          preset: p.preset || "custom_duration",
          benefits: p.benefits || {},
          isActive: !p.isActive
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Plan update failed.");
      toast.success(`Plan '${p.name}' ${!p.isActive ? "activated" : "hidden"}.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  };

  const deletePlan = async (planId: string) => {
    if (!window.confirm(`Delete VIP plan '${planId}' permanently?`)) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/admin/vip/plans?planId=${encodeURIComponent(planId)}`, {
        method: "DELETE"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Plan deletion failed.");
      toast.success(`Plan '${planId}' deleted.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  };

  const createRedeemCode = async () => {
    setBusy(true);
    try {
      const expiresAt = codeForm.expiresLocal ? new Date(codeForm.expiresLocal).toISOString() : null;
      const res = await authFetch("/api/admin/vip/redeem-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: codeForm.code.trim().toUpperCase() || undefined,
          durationDays: Number(codeForm.durationDays),
          maxUses: Number(codeForm.maxUses),
          expiresAt,
          planName: codeForm.planName.trim() || "VIP Redeem Pass",
          notes: codeForm.notes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to create redeem code.");
      toast.success(`Created redeem code: ${json.code} (${json.durationDays}d, ${json.maxUses} use(s))`);
      setCodeModalOpen(false);
      setCodeForm({
        code: "",
        durationDays: 30,
        maxUses: 1,
        expiresLocal: "",
        planName: "VIP Redeem Pass",
        notes: ""
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Create failed.");
    } finally {
      setBusy(false);
    }
  };

  const toggleRedeemCode = async (code: string, isActive: boolean) => {
    setBusy(true);
    try {
      const res = await authFetch("/api/admin/vip/redeem-codes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, isActive: !isActive })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to update code.");
      toast.success(`Code ${code} ${!isActive ? "enabled" : "disabled"}.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  };

  const deleteRedeemCode = async (code: string) => {
    if (!window.confirm(`Delete redeem code '${code}'?`)) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/admin/vip/redeem-codes?code=${encodeURIComponent(code)}`, {
        method: "DELETE"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Delete failed.");
      toast.success(`Deleted redeem code ${code}.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  };

  const saveGateway = async (provider: "zapupi" | "stripe", clear = false) => {
    setBusy(true);
    try {
      const payload =
        provider === "zapupi"
          ? {
              provider: "zapupi",
              clear,
              enabled: zapEnabled,
              ...(zapKeyInput.trim() ? { zapKey: zapKeyInput.trim() } : {}),
              ...(zapWebhookSecretInput.trim() ? { zapWebhookSecret: zapWebhookSecretInput.trim() } : {})
            }
          : {
              provider: "stripe",
              clear,
              enabled: stripeEnabled,
              ...(stripeKeyInput.trim() ? { stripeSecretKey: stripeKeyInput.trim() } : {}),
              ...(stripeWebhookInput.trim() ? { stripeWebhookSecret: stripeWebhookInput.trim() } : {})
            };

      const res = await authFetch("/api/admin/vip/gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Gateway save failed.");
      toast.success(clear ? `${provider.toUpperCase()} credentials cleared.` : `${provider.toUpperCase()} configuration saved securely.`);
      setZapKeyInput("");
      setZapWebhookSecretInput("");
      setStripeKeyInput("");
      setStripeWebhookInput("");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gateway update failed.");
    } finally {
      setBusy(false);
    }
  };

  const runMemberAction = async (uid: string, actionOverride?: typeof memberAction) => {
    const effectiveAction = actionOverride || memberAction;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        action: effectiveAction,
        notes: actionNotes.trim()
      };
      if (effectiveAction === "grant") {
        payload.planId = actionPlanId;
        payload.durationDays = Number(actionDays);
      } else if (effectiveAction === "extend") {
        payload.extendDays = Number(actionDays);
      } else if (effectiveAction === "change_plan") {
        payload.planId = actionPlanId;
        payload.recalculateExpiry = true;
      }

      const res = await authFetch(`/api/admin/vip/members/${encodeURIComponent(uid)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "VIP member update failed.");
      toast.success(`VIP action (${effectiveAction}) applied cleanly.`);
      setSelectedMember(null);
      setDirectGrantUid("");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const triggerExpirySweep = async () => {
    setBusy(true);
    try {
      const res = await authFetch("/api/admin/vip/expire-run", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Sweep failed.");
      toast.success(
        `Sweep done: checked ${json.checked}, expired ${json.expiredCount}, reminders ${json.remindedCount}`
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sweep error.");
    } finally {
      setBusy(false);
    }
  };

  const refundPayment = async (orderId: string) => {
    const promptInput = window.prompt(`Enter refund / cancellation reason for order ${orderId}:`);
    if (promptInput === null) return;
    const reason = promptInput.trim() || "Admin refund";
    setBusy(true);
    try {
      const res = await authFetch("/api/admin/vip/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, reason })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Refund failed.");
      toast.success(`Order ${orderId} marked refunded and associated membership revoked.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Refund failed.");
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    try {
      const res = await authFetch("/api/admin/vip/members?format=csv", { cache: "no-store" });
      if (!res.ok) throw new Error("Export failed.");
      const csv = await res.text();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `novafilm-vip-members-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("VIP members CSV exported.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "CSV export failed.");
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast.success(`${label} copied`);
    } catch {
      toast.info(txt);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="VIP Console error" message={error} onRetry={loadAll} />;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold text-white">VIP Membership Console</h1>
            <VipBadge compact />
          </div>
          <p className="text-xs text-[#A1A1AA]">
            INR plans &amp; custom builder, ZapUPI &amp; Stripe gateway setup, single/multi-use redeem codes, and member controls.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="gold" onClick={() => setCodeModalOpen(true)}>
            <Ticket className="h-3.5 w-3.5" /> New Redeem Code
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={triggerExpirySweep}>
            <Clock className="h-3.5 w-3.5" /> Expiry Sweep
          </Button>
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button size="sm" variant="secondary" onClick={loadAll}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {(
          [
            ["overview", "Overview"],
            ["plans", `Plans (${plans.length})`],
            ["codes", `Redeem Codes (${redeemCodes.length})`],
            ["gateways", "Gateways (ZapUPI / Stripe)"],
            ["members", `Members (${members.length})`],
            ["payments", `Payments (${payments.length})`],
            ["audit", `VIP Audit (${auditLogs.length})`]
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === key
                ? "bg-[#FBBF24] text-black shadow-lg shadow-[#FBBF24]/20"
                : "border border-white/10 bg-[#11131A] text-[#A1A1AA] hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* OVERVIEW TAB */}
      {tab === "overview" && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-[#A1A1AA]">Active VIPs</p>
              <p className="mt-1 text-2xl font-extrabold text-[#FBBF24]">{overview.counts?.active ?? 0}</p>
              <p className="mt-0.5 text-[10px] text-[#71717A]">
                {overview.counts?.conversionPct ?? 0}% of {overview.counts?.totalUsersCount ?? 0} users
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[#A1A1AA]">Expiring ≤7d / Inactive</p>
              <p className="mt-1 text-2xl font-extrabold text-white">
                {overview.counts?.expiringSoonCount ?? 0}{" "}
                <span className="text-sm font-semibold text-[#71717A]">
                  / {(overview.counts?.expired ?? 0) + (overview.counts?.suspended ?? 0) + (overview.counts?.revoked ?? 0)}
                </span>
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[#A1A1AA]">Redeem Codes</p>
              <p className="mt-1 text-2xl font-extrabold text-[#6EE7B7]">{redeemCodes.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[#A1A1AA]">Custom / Active Plans</p>
              <p className="mt-1 text-2xl font-extrabold text-white">{overview.counts?.plansCount ?? 0}</p>
            </Card>
          </div>

          {Array.isArray(overview.planBreakdown) && overview.planBreakdown.length > 0 && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">Active Subscription Breakdown by Plan</h2>
                <span className="text-[11px] text-[#71717A]">
                  Paid: {overview.counts?.paidCount ?? 0} · Admin Grants: {overview.counts?.adminGrantCount ?? 0}
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {overview.planBreakdown.map((pb: { planName: string; count: number }) => {
                  const pct = overview.counts?.active ? Math.round((pb.count / overview.counts.active) * 100) : 0;
                  return (
                    <div key={pb.planName} className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <strong className="truncate text-white">{pb.planName}</strong>
                        <span className="font-bold text-[#FBBF24]">{pb.count} ({pct}%)</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className="h-full bg-[#FBBF24]" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card className="min-w-0 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <CreditCard className="h-4 w-4 text-[#FBBF24]" /> Payment Gateway Status (INR)
                </h2>
                <Button size="sm" variant="secondary" onClick={() => setTab("gateways")}>
                  Configure ZapUPI / Stripe
                </Button>
              </div>
              <div className="space-y-2 text-xs">
                {(overview.providers || []).map((prov: any) => (
                  <div
                    key={prov.provider}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0A0A0D] px-3 py-2.5"
                  >
                    <span className="font-semibold text-white">{prov.label || prov.provider}</span>
                    {prov.configured ? (
                      <Badge tone="green">Configured ({prov.source || "server"})</Badge>
                    ) : (
                      <Badge tone="orange">API Key Needed</Badge>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#71717A]">
                Verified revenue:{" "}
                {Object.keys(overview.verifiedRevenueByCurrency || {}).length === 0
                  ? "INR 0"
                  : Object.entries(overview.verifiedRevenueByCurrency)
                      .map(([cur, amt]) => `${cur} ${amt}`)
                      .join(" • ")}
              </p>
            </Card>

            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <UserCheck className="h-4 w-4 text-[#10B981]" /> Quick Grant VIP by UID
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Grant VIP directly to a user UID or generate a multi/single-use Redeem Code to share with users.
              </p>
              <div className="space-y-2">
                <input
                  type="text"
                  value={directGrantUid}
                  onChange={(e) => setDirectGrantUid(e.target.value)}
                  placeholder="Firebase User UID..."
                  className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#FBBF24]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={actionPlanId}
                    onChange={(e) => setActionPlanId(e.target.value)}
                    className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
                  >
                    {plans.length === 0 ? (
                      <option value="vip_30_days">VIP Monthly (30d)</option>
                    ) : (
                      plans.map((p) => (
                        <option key={p.planId} value={p.planId}>
                          {p.name} ({p.durationDays}d)
                        </option>
                      ))
                    )}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={actionDays}
                    onChange={(e) => setActionDays(Number(e.target.value))}
                    className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
                    placeholder="Days"
                  />
                </div>
                <Button
                  size="sm"
                  variant="gold"
                  disabled={busy || !directGrantUid.trim()}
                  onClick={() => {
                    setMemberAction("grant");
                    runMemberAction(directGrantUid.trim(), "grant");
                  }}
                >
                  <Crown className="h-3.5 w-3.5" /> Grant VIP Now
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* PLANS TAB */}
      {tab === "plans" && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between gap-2">
            <p className="text-xs text-[#A1A1AA]">
              Create, customize, activate/hide, or delete your own VIP plans in INR (or custom currency).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={seedDefaultPlans}>
                <Sparkles className="h-3.5 w-3.5" /> Seed Default INR Plans
              </Button>
              <Button
                size="sm"
                variant="gold"
                onClick={() => {
                  setPlanForm({
                    planId: "",
                    name: "",
                    description: "",
                    price: 299,
                    currency: "INR",
                    durationDays: 30,
                    preset: "30_days",
                    isActive: true,
                    vipOnlyMovies: true,
                    vipOnlySeriesAndEpisodes: true,
                    vipOnlyCategories: true,
                    adFreeExperience: true,
                    premiumPlayerFeatures: true,
                    exclusiveProfileThemes: true,
                    vipBadge: true,
                    priorityFeatureAccess: true,
                    customBenefitsText: "VIP-Only Movies & Series\nAd-Free Streaming\nVIP Profile Badge"
                  });
                  setPlanModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Create Custom VIP Plan
              </Button>
            </div>
          </div>

          <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {plans.length === 0 ? (
              <Card className="col-span-full text-center text-xs text-[#A1A1AA]">
                No custom plans saved in Firestore yet. Click &ldquo;Create Custom VIP Plan&rdquo; or &ldquo;Seed Default INR Plans&rdquo;.
              </Card>
            ) : (
              plans.map((p) => (
                <Card key={p.planId} className="flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={p.isActive ? "gold" : "default"}>
                        {p.isActive ? "Active" : "Hidden"}
                      </Badge>
                      <span className="font-mono text-[11px] text-[#71717A]">{p.planId}</span>
                    </div>
                    <h3 className="mt-2 text-lg font-extrabold text-white">{p.name}</h3>
                    <p className="mt-1 text-xs text-[#A1A1AA]">{p.description}</p>
                    <p className="mt-3 text-2xl font-black text-[#FBBF24]">
                      {p.currency === "INR" ? `₹${p.price}` : `${p.currency} ${p.price}`}{" "}
                      <span className="text-xs font-normal text-[#A1A1AA]">
                        {p.currency} / {p.durationDays} days
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPlanForm({
                          planId: p.planId,
                          name: p.name,
                          description: p.description,
                          price: p.price,
                          currency: p.currency || "INR",
                          durationDays: p.durationDays,
                          preset: p.preset || "custom_duration",
                          isActive: p.isActive !== false,
                          vipOnlyMovies: p.benefits?.vipOnlyMovies !== false,
                          vipOnlySeriesAndEpisodes: p.benefits?.vipOnlySeriesAndEpisodes !== false,
                          vipOnlyCategories: p.benefits?.vipOnlyCategories !== false,
                          adFreeExperience: p.benefits?.adFreeExperience !== false,
                          premiumPlayerFeatures: p.benefits?.premiumPlayerFeatures !== false,
                          exclusiveProfileThemes: p.benefits?.exclusiveProfileThemes !== false,
                          vipBadge: p.benefits?.vipBadge !== false,
                          priorityFeatureAccess: p.benefits?.priorityFeatureAccess !== false,
                          customBenefitsText: (p.benefits?.customBenefits || []).join("\n")
                        });
                        setPlanModalOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => togglePlanActive(p)}>
                      {p.isActive ? "Hide" : "Activate"}
                    </Button>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => deletePlan(p.planId)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* REDEEM CODES TAB */}
      {tab === "codes" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#A1A1AA]">
              Issue VIP redeem codes for 1, 2, or N users with custom VIP duration (days) and optional code expiration date. Users cannot view or list unused codes.
            </p>
            <Button size="sm" variant="gold" onClick={() => setCodeModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Create Redeem Code
            </Button>
          </div>

          <div className="space-y-3">
            {redeemCodes.length === 0 ? (
              <Card className="p-8 text-center text-xs text-[#A1A1AA]">
                No redeem codes created yet. Click &ldquo;Create Redeem Code&rdquo; to generate a VIP pass code.
              </Card>
            ) : (
              redeemCodes.map((c) => (
                <Card
                  key={c.code}
                  className="flex flex-col justify-between gap-4 md:flex-row md:items-center"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-extrabold tracking-wider text-[#FBBF24]">
                        {c.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(c.code, "Code")}
                        className="rounded-lg border border-white/10 bg-[#181B25] px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-white"
                      >
                        <Copy className="inline h-3 w-3" /> Copy
                      </button>
                      <Badge
                        tone={
                          c.effectiveStatus === "active"
                            ? "green"
                            : c.effectiveStatus === "exhausted"
                              ? "gold"
                              : c.effectiveStatus === "expired"
                                ? "orange"
                                : "red"
                        }
                      >
                        {c.effectiveStatus}
                      </Badge>
                      <Badge tone="primary">{c.durationDays} days VIP</Badge>
                      <Badge>
                        {c.usedCount} / {c.maxUses} users used
                      </Badge>
                    </div>
                    <p className="text-xs text-[#A1A1AA]">
                      Pass: <strong className="text-white">{c.planName}</strong>
                      {c.expiresAt ? ` • Code expires: ${new Date(c.expiresAt).toLocaleString()}` : " • No code expiry date"}
                      {c.notes ? ` • Note: ${c.notes}` : ""}
                    </p>
                    {c.redemptions?.length > 0 && (
                      <p className="text-[11px] text-[#71717A]">
                        Claimed by:{" "}
                        {c.redemptions
                          .map((r: any) => `${r.email || r.uid} (${new Date(r.redeemedAt).toLocaleDateString()})`)
                          .join(", ")}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => toggleRedeemCode(c.code, c.isActive)}
                    >
                      {c.isActive ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => deleteRedeemCode(c.code)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* GATEWAYS TAB (ZAPUPI & STRIPE) */}
      {tab === "gateways" && (
        <div className="grid min-w-0 gap-6 lg:grid-cols-2">
          <Card className="min-w-0 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[#FBBF24]" />
                <div>
                  <h2 className="text-base font-bold text-white">ZapUPI Payment Gateway (INR / UPI)</h2>
                  <p className="text-xs text-[#A1A1AA]">
                    Integrates <code>https://pay.zapupi.com/api/create-order</code> &amp;{" "}
                    <code>order-status</code> server verification.
                  </p>
                </div>
              </div>
              <Badge tone={gatewaysData?.gateways?.zapupi?.configured ? "green" : "orange"}>
                {gatewaysData?.gateways?.zapupi?.configured ? "Configured" : "Key Required"}
              </Badge>
            </div>

            {gatewaysData?.gateways?.zapupi?.configured && (
              <div className="rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 p-3 text-xs text-[#6EE7B7]">
                Active Key: <code className="font-mono">{gatewaysData.gateways.zapupi.maskedKey}</code> (Source:{" "}
                {gatewaysData.gateways.zapupi.source})
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A1A1AA]">ZapUPI Webhook URL (set in ZapUPI dashboard):</span>
                <button
                  type="button"
                  onClick={() =>
                    copyText(gatewaysData?.gateways?.zapupi?.webhookUrl || "", "Webhook URL")
                  }
                  className="text-[#FBBF24] hover:underline"
                >
                  Copy
                </button>
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-white">
                {gatewaysData?.gateways?.zapupi?.webhookUrl || "/api/webhooks/payments/zapupi"}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                ZapUPI API Key (<code>zap_key</code>)
              </label>
              <input
                type="password"
                value={zapKeyInput}
                onChange={(e) => setZapKeyInput(e.target.value)}
                placeholder="Enter new ZapUPI key (stored server-only, never exposed to users)"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none focus:border-[#FBBF24]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                Optional Webhook Header Secret (<code>X-Zapupi-Secret</code>)
              </label>
              <input
                type="password"
                value={zapWebhookSecretInput}
                onChange={(e) => setZapWebhookSecretInput(e.target.value)}
                placeholder="Optional extra webhook secret"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none focus:border-[#FBBF24]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-white">
              <input
                type="checkbox"
                checked={zapEnabled}
                onChange={(e) => setZapEnabled(e.target.checked)}
              />
              Enable ZapUPI Checkout on `/vip`
            </label>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="gold" disabled={busy} onClick={() => saveGateway("zapupi", false)}>
                Save ZapUPI Config
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => saveGateway("zapupi", true)}>
                Clear Key
              </Button>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Stripe Gateway (INR / International)</h2>
                <p className="text-xs text-[#A1A1AA]">
                  HMAC-verified Stripe Checkout Sessions + Webhook endpoint.
                </p>
              </div>
              <Badge tone={gatewaysData?.gateways?.stripe?.configured ? "green" : "orange"}>
                {gatewaysData?.gateways?.stripe?.configured ? "Configured" : "Keys Needed"}
              </Badge>
            </div>

            {gatewaysData?.gateways?.stripe?.configured && (
              <div className="rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 p-3 text-xs text-[#6EE7B7]">
                Active Key: <code className="font-mono">{gatewaysData.gateways.stripe.maskedKey}</code> (Source:{" "}
                {gatewaysData.gateways.stripe.source})
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Stripe Secret Key</label>
              <input
                type="password"
                value={stripeKeyInput}
                onChange={(e) => setStripeKeyInput(e.target.value)}
                placeholder="sk_live_... or sk_test_..."
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Stripe Webhook Secret</label>
              <input
                type="password"
                value={stripeWebhookInput}
                onChange={(e) => setStripeWebhookInput(e.target.value)}
                placeholder="whsec_..."
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-white">
              <input
                type="checkbox"
                checked={stripeEnabled}
                onChange={(e) => setStripeEnabled(e.target.checked)}
              />
              Enable Stripe Checkout on `/vip`
            </label>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => saveGateway("stripe", false)}>
                Save Stripe Config
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => saveGateway("stripe", true)}>
                Clear Stripe Keys
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* MEMBERS TAB */}
      {tab === "members" && (
        <Card className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#71717A]" />
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search by UID, email, display name, plan..."
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FBBF24]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="suspended">Suspended</option>
              <option value="revoked">Revoked</option>
            </select>
            <Button size="sm" variant="secondary" onClick={loadAll}>
              Apply
            </Button>
          </div>

          <div className="space-y-2.5">
            {members.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-[#A1A1AA]">
                No VIP memberships match the current filter.
              </p>
            ) : (
              members.map((m) => {
                const activeMem = m.activeMembership;
                const isFreeNone = m.effectiveStatus === "none";
                return (
                  <div
                    key={activeMem?.membershipId || m.uid}
                    className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#0A0A0D] p-3.5 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-white">
                          {m.email || m.displayName || m.uid}
                        </span>
                        <Badge
                          tone={
                            m.effectiveStatus === "active"
                              ? "gold"
                              : m.effectiveStatus === "suspended"
                                ? "orange"
                                : isFreeNone
                                  ? "default"
                                  : "red"
                          }
                        >
                          {isFreeNone ? "free" : m.effectiveStatus}
                        </Badge>
                        {activeMem?.source ? <Badge>{activeMem.source}</Badge> : null}
                        {activeMem?.planName ? <Badge tone="primary">{activeMem.planName}</Badge> : null}
                      </div>
                      <p className="mt-1 break-all text-xs text-[#71717A]">
                        UID: <span className="font-mono">{m.uid}</span> • Expires:{" "}
                        {activeMem?.expiresAt ? new Date(activeMem.expiresAt).toLocaleString() : "N/A"} ({m.remainingDays ?? 0}d left)
                      </p>
                      {activeMem?.notes ? <p className="mt-0.5 break-words text-xs text-[#A1A1AA]">Note: {activeMem.notes}</p> : null}
                    </div>
                    <Button
                      size="sm"
                      variant={isFreeNone ? "gold" : "secondary"}
                      onClick={() => {
                        setSelectedMember(m);
                        setMemberAction(isFreeNone ? "grant" : "extend");
                        setActionNotes(activeMem?.notes || "");
                      }}
                    >
                      {isFreeNone ? "Grant VIP" : "Manage"}
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      )}

      {/* PAYMENTS TAB */}
      {tab === "payments" && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Order &amp; Payment Verification Log (INR)</h2>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#A1A1AA]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#FCD34D]" />
              VIP activation occurs only after ZapUPI order-status / Stripe signature verification.
            </span>
          </div>
          {payments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-[#A1A1AA]">
              No payment orders recorded yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {payments.map((p) => (
                <div
                  key={p.orderId || p.paymentId}
                  className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0A0D] p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-mono text-xs font-bold text-white">{p.orderId}</span>
                      <Badge
                        tone={
                          p.status === "verified"
                            ? "green"
                            : p.status === "refunded" || p.status === "failed"
                              ? "red"
                              : "orange"
                        }
                      >
                        {p.status}
                      </Badge>
                      <Badge>{p.provider}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-[#A1A1AA]">
                      UID: {p.uid} • Plan: {p.planName || p.planId} • Amount: {p.currency} {p.amount}
                    </p>
                  </div>
                  {p.status === "verified" && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => refundPayment(p.orderId)}
                    >
                      <UserX className="h-3.5 w-3.5" /> Refund &amp; Revoke
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* VIP AUDIT TAB */}
      {tab === "audit" && (
        <Card className="space-y-2.5">
          {auditLogs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-[#A1A1AA]">
              No VIP audit logs recorded yet.
            </p>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="gold">{log.action}</Badge>
                    <span className="font-semibold text-white">{log.entity}</span>
                    {log.targetUid ? <span className="font-mono text-[#A1A1AA]">→ {log.targetUid}</span> : null}
                  </div>
                  <span className="text-[#71717A]">
                    {log.actorEmail || log.actorUid} •{" "}
                    {log.createdAt ? new Date(log.createdAt).toLocaleString() : ""}
                  </span>
                </div>
              </div>
            ))
          )}
        </Card>
      )}

      {/* Plan Create/Edit Modal */}
      <Modal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={planForm.planId ? `Edit Plan: ${planForm.planId}` : "Create Custom VIP Plan"}
        maxWidth="max-w-xl"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Plan ID (optional slug)</label>
              <input
                type="text"
                value={planForm.planId}
                onChange={(e) => setPlanForm({ ...planForm, planId: e.target.value })}
                placeholder="vip_monthly"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Plan Name</label>
              <input
                type="text"
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                placeholder="VIP Monthly"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Description</label>
            <input
              type="text"
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              placeholder="Full VIP movies, series, ad-free mode and VIP badge."
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Price</label>
              <input
                type="number"
                min={0}
                value={planForm.price}
                onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Currency</label>
              <input
                type="text"
                value={planForm.currency}
                onChange={(e) => setPlanForm({ ...planForm, currency: e.target.value.toUpperCase() })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Duration (days)</label>
              <input
                type="number"
                min={1}
                value={planForm.durationDays}
                onChange={(e) => setPlanForm({ ...planForm, durationDays: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#0A0A0D] p-3 text-xs text-white">
            {(
              [
                ["vipOnlyMovies", "VIP Movies"],
                ["vipOnlySeriesAndEpisodes", "VIP Series & Episodes"],
                ["vipOnlyCategories", "VIP Categories"],
                ["adFreeExperience", "Ad-Free Mode"],
                ["premiumPlayerFeatures", "Premium Player"],
                ["exclusiveProfileThemes", "Gold Profile Theme"],
                ["vipBadge", "VIP Badge"],
                ["priorityFeatureAccess", "Priority Access"]
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={planForm[k]}
                  onChange={(e) => setPlanForm({ ...planForm, [k]: e.target.checked })}
                />
                {lbl}
              </label>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
              Extra Benefits (one per line)
            </label>
            <textarea
              rows={2}
              value={planForm.customBenefitsText}
              onChange={(e) => setPlanForm({ ...planForm, customBenefitsText: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-white">
            <input
              type="checkbox"
              checked={planForm.isActive}
              onChange={(e) => setPlanForm({ ...planForm, isActive: e.target.checked })}
            />
            Plan Active on Public `/vip` Pricing Page
          </label>

          <Button variant="gold" className="w-full" disabled={busy} onClick={savePlan}>
            <CheckCircle2 className="h-4 w-4" /> Save VIP Plan
          </Button>
        </div>
      </Modal>

      {/* Redeem Code Create Modal */}
      <Modal
        open={codeModalOpen}
        onClose={() => setCodeModalOpen(false)}
        title="Create VIP Redeem Code"
        subtitle="Select VIP days granted, max users allowed (1, 2, or N), and optional code expiry date."
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
              Custom Code (leave blank to auto-generate e.g. CDVIP-XXXX-XXXX)
            </label>
            <input
              type="text"
              maxLength={32}
              value={codeForm.code}
              onChange={(e) => setCodeForm({ ...codeForm, code: e.target.value.toUpperCase() })}
              placeholder="VIP30-FRIEND"
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 font-mono text-xs uppercase text-white outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                VIP Duration (Days granted)
              </label>
              <input
                type="number"
                min={1}
                max={3650}
                value={codeForm.durationDays}
                onChange={(e) => setCodeForm({ ...codeForm, durationDays: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
                Max Users Allowed (e.g. 1 or 2)
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={codeForm.maxUses}
                onChange={(e) => setCodeForm({ ...codeForm, maxUses: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">
              Code Expiry Date &amp; Time (Optional — unused codes stop working after this date)
            </label>
            <input
              type="datetime-local"
              value={codeForm.expiresLocal}
              onChange={(e) => setCodeForm({ ...codeForm, expiresLocal: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Pass Title</label>
            <input
              type="text"
              value={codeForm.planName}
              onChange={(e) => setCodeForm({ ...codeForm, planName: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Admin Note (Optional)</label>
            <input
              type="text"
              value={codeForm.notes}
              onChange={(e) => setCodeForm({ ...codeForm, notes: e.target.value })}
              placeholder="Issued to two beta users"
              className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <Button variant="gold" className="w-full" disabled={busy} onClick={createRedeemCode}>
            <Ticket className="h-4 w-4" /> Create Redeem Code
          </Button>
        </div>
      </Modal>

      {/* Member Action Modal */}
      <Modal
        open={Boolean(selectedMember)}
        onClose={() => setSelectedMember(null)}
        title="Manage VIP Member"
        subtitle={selectedMember ? `${selectedMember.email || selectedMember.displayName || selectedMember.uid}` : undefined}
      >
        {selectedMember && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Action</label>
              <select
                value={memberAction}
                onChange={(e) => setMemberAction(e.target.value as any)}
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="extend">Extend Expiry Days</option>
                <option value="grant">Grant New / Replace Plan</option>
                <option value="change_plan">Change Plan</option>
                <option value="suspend">Suspend VIP</option>
                <option value="restore">Restore VIP</option>
                <option value="revoke">Revoke VIP</option>
                <option value="update_notes">Update Admin Notes</option>
              </select>
            </div>

            {(memberAction === "grant" || memberAction === "change_plan") && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Target Plan</label>
                <select
                  value={actionPlanId}
                  onChange={(e) => setActionPlanId(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
                >
                  {plans.length === 0 ? (
                    <option value="vip_30_days">VIP Monthly (30 days)</option>
                  ) : (
                    plans.map((p) => (
                      <option key={p.planId} value={p.planId}>
                        {p.name} ({p.durationDays} days)
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {(memberAction === "grant" || memberAction === "extend") && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Days</label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={actionDays}
                  onChange={(e) => setActionDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Audit Notes</label>
              <textarea
                rows={2}
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Reason recorded in VIP audit log..."
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <Button
              variant={memberAction === "revoke" || memberAction === "suspend" ? "danger" : "gold"}
              className="w-full"
              disabled={busy}
              onClick={() => runMemberAction(selectedMember.uid)}
            >
              Confirm {memberAction}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
