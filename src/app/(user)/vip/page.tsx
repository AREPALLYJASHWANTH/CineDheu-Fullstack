"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Check, Crown, History, KeyRound, ShieldCheck, Sparkles, Ticket } from "lucide-react";
import type { PaymentProvider, VipMembership, VipPayment, VipPlan } from "@/lib/schemas/vip";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

interface ProviderInfo {
  provider: PaymentProvider;
  label?: string;
  configured: boolean;
}

function formatPrice(price: number, currency: string) {
  const c = (currency || "INR").toUpperCase();
  if (c === "INR") return `₹${price} INR`;
  return `${c} ${price}`;
}

interface VipStatusPayload {
  membershipType: "FREE" | "VIP";
  isVip: boolean;
  effectiveStatus: string;
  remainingDays: number;
  activeMembership: VipMembership | null;
  serverTime: string;
  membershipHistory: VipMembership[];
  paymentHistory: VipPayment[];
  providers: ProviderInfo[];
}

function VipInner() {
  const searchParams = useSearchParams();
  const orderIdParam = searchParams.get("orderId");
  const providerParam = searchParams.get("provider") as PaymentProvider | null;
  const sessionIdParam = searchParams.get("session_id");
  const cancelledParam = searchParams.get("cancelled");
  const failedParam = searchParams.get("failed");
  const returnTo = searchParams.get("returnTo");

  const { user, appConfig, authFetch, openAuthModal, refreshSessionAndVip } = useAuth();
  const vipEnabled = appConfig?.featureFlags?.vipSubscriptionsEnabled !== false;
  const [plans, setPlans] = useState<VipPlan[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [statusData, setStatusData] = useState<VipStatusPayload | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProvider>("zapupi");
  const [renewalMode, setRenewalMode] = useState<"extend_from_current" | "start_from_now">("extend_from_current");
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [redeemInput, setRedeemInput] = useState("");
  const [redeeming, setRedeeming] = useState(false);

  const loadVipData = async () => {
    setLoadError("");
    try {
      const plansRes = await fetch("/api/user/vip/plans", { cache: "no-store" });
      if (!plansRes.ok) {
        const errJson = await plansRes.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || "Failed to load VIP plans.");
      }
      const pj = await plansRes.json();
      setPlans(pj.plans || []);
      const nextProviders = (pj.providers || []).filter((p: ProviderInfo) => p.configured);
      setProviders(nextProviders);
      if (nextProviders.length > 0) {
        setSelectedProvider((prev) =>
          nextProviders.some((p: ProviderInfo) => p.provider === prev) ? prev : nextProviders[0].provider
        );
      }
      if (user) {
        const stRes = await authFetch("/api/user/vip/status", { cache: "no-store" });
        if (stRes.ok) {
          const sj = (await stRes.json()) as VipStatusPayload;
          setStatusData(sj);
          const nextStProviders = (sj.providers || []).filter((p) => p.configured);
          if (nextStProviders.length > 0) {
            setProviders(nextStProviders);
            setSelectedProvider((prev) =>
              nextStProviders.some((p) => p.provider === prev) ? prev : nextStProviders[0].provider
            );
          }
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load VIP data.");
    } finally {
      setProvidersLoaded(true);
    }
  };

  useEffect(() => {
    loadVipData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  useEffect(() => {
    if (cancelledParam === "1") {
      toast.info("Payment was cancelled. No charge was applied.");
    } else if (failedParam === "1") {
      toast.error("Payment failed or could not be completed. Please try again.");
    }
  }, [cancelledParam, failedParam]);

  // Verify returning payment server-side (never trusting URL callback alone)
  useEffect(() => {
    if (!user || !orderIdParam || !providerParam) return;
    setVerifying(true);
    authFetch("/api/user/vip/payments/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId: orderIdParam,
        provider: providerParam,
        providerSessionId: sessionIdParam || undefined
      })
    })
      .then(async (res) => {
        const json = await res.json();
        if (res.ok && json.verified) {
          toast.success("Payment verified! Your NovaFilm VIP membership is active.");
          await refreshSessionAndVip();
          await loadVipData();
        } else {
          toast.info(json.message || json.error?.message || "Payment is awaiting verification.");
        }
      })
      .catch(() => {})
      .finally(() => setVerifying(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, orderIdParam, providerParam, sessionIdParam]);

  const handleSubscribe = async (plan: VipPlan) => {
    if (!user) {
      openAuthModal({
        mode: "signin",
        reason: `Sign in to subscribe to ${plan.name}.`
      });
      return;
    }
    setBusyPlanId(plan.planId);
    try {
      const res = await authFetch("/api/user/vip/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.planId,
          provider: selectedProvider,
          renewalMode
        })
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || "Checkout unavailable.");
        return;
      }
      if (json.checkoutUrl) {
        window.location.href = json.checkoutUrl;
      } else {
        toast.info(json.message || `Order ${json.orderId} created.`);
        await loadVipData();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not initiate checkout.");
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = redeemInput.trim().toUpperCase();
    if (!cleaned) {
      toast.error("Enter a redeem code first.");
      return;
    }
    if (!user) {
      openAuthModal({
        mode: "signin",
        reason: "Sign in to claim your VIP redeem code."
      });
      return;
    }
    setRedeeming(true);
    try {
      const res = await authFetch("/api/user/vip/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleaned })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json?.error?.message || "Could not redeem code.");
        return;
      }
      toast.success(`VIP unlocked for ${json.durationDays} days via code ${json.code}!`);
      setRedeemInput("");
      await refreshSessionAndVip();
      await loadVipData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to redeem code.");
    } finally {
      setRedeeming(false);
    }
  };

  const active = statusData?.activeMembership;
  const isVip = Boolean(statusData?.isVip);
  const readyProviders = providers.filter((p) => p.configured);

  return (
    <div className="space-y-6 md:space-y-8">
      {loadError && <ErrorBanner title="VIP data unavailable" message={loadError} onRetry={loadVipData} />}
      {!vipEnabled && (
        <div className="rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 p-4 text-xs text-[#FCD34D]">
          Online VIP purchases are temporarily paused by the administrator. Redeem codes can still be claimed if available.
        </div>
      )}
      {verifying && (
        <div className="rounded-2xl border border-[#FBBF24]/40 bg-[#FBBF24]/15 p-4 text-xs text-[#FBBF24]">
          Verifying payment status securely with payment provider…
        </div>
      )}

      {/* Dark-and-Gold VIP Membership Card */}
      <section className="vip-gold-card overflow-hidden rounded-3xl p-5 sm:p-6 md:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBBF24]/20 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#FBBF24]">
                <Crown className="h-3.5 w-3.5" /> NovaFilm VIP Membership
              </span>
              {user && isVip && <VipBadge />}
              {user && !isVip && (
                <Badge tone={statusData?.effectiveStatus === "suspended" || statusData?.effectiveStatus === "revoked" ? "red" : "default"}>
                  {statusData?.effectiveStatus === "none" ? "FREE MEMBER" : statusData?.effectiveStatus?.toUpperCase() || "FREE"}
                </Badge>
              )}
            </div>
            <h1 className="font-display text-xl font-extrabold text-white sm:text-2xl md:text-3xl [overflow-wrap:anywhere]">
              {user ? user.displayName || user.email : "Elevate Your NovaFilm Experience"}
            </h1>
            <p className="max-w-xl text-xs text-[#D4D4D8] md:text-sm">
              Unlock VIP-only movies, series, episodes, curated categories, exclusive dark-gold profile themes, and VIP member badges.
            </p>
          </div>

          <div className="w-full rounded-2xl border border-[#FBBF24]/30 bg-black/45 p-4 sm:w-auto sm:min-w-[230px]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]">
              {isVip ? "Active Plan" : "Current Status"}
            </div>
            <div className="mt-1 font-display text-lg font-extrabold text-white">
              {active?.planName || (isVip ? "NovaFilm VIP" : "FREE Tier")}
            </div>
            {user && active ? (
              <div className="mt-2 space-y-1 text-[11px] text-[#A1A1AA]">
                <div className="flex items-center justify-between gap-3">
                  <span>Start date</span>
                  <span className="text-white">{new Date(active.startsAt).toLocaleDateString()}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span>Expiry date</span>
                  <span className="text-white">{new Date(active.expiresAt).toLocaleDateString()}</span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-1">
                  <span>Remaining (server time)</span>
                  <strong className="text-[#FBBF24]">
                    {isVip ? `${statusData?.remainingDays || 0} days` : "0 days"}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="mt-2 text-xs text-[#A1A1AA]">
                {user ? "No active VIP subscription." : "Sign in to view or upgrade your membership."}
              </div>
            )}
          </div>
        </div>

        {returnTo && isVip && (
          <div className="mt-4 flex items-center justify-between rounded-xl border border-[#10B981]/35 bg-[#10B981]/15 p-3 text-xs text-[#6EE7B7]">
            <span>Your VIP membership is active. You can now open the protected title!</span>
            <Link href={returnTo}>
              <Button size="sm" variant="gold">Return to Title</Button>
            </Link>
          </div>
        )}
      </section>

      {/* Provider Selector & Renewal Rule */}
      <section className="rounded-2xl border border-white/10 bg-[#11131A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Payment Gateway &amp; Renewal Mode</h2>
            <p className="text-xs text-[#71717A]">
              VIP activates only after trusted server-side payment verification or verified webhook confirmation.
            </p>
          </div>
          {isVip && (
            <select
              value={renewalMode}
              onChange={(e) => setRenewalMode(e.target.value as typeof renewalMode)}
              className="h-9 rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
            >
              <option value="extend_from_current">Extend from current expiry date</option>
              <option value="start_from_now">Restart duration from today</option>
            </select>
          )}
        </div>

        {!providersLoaded ? (
          <div className="text-xs text-[#71717A]">Checking available payment methods…</div>
        ) : readyProviders.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {readyProviders.map((info) => {
              const p = info.provider;
              const activeBtn = selectedProvider === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedProvider(p)}
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                    activeBtn
                      ? "border-[#FBBF24] bg-[#FBBF24]/15 text-white"
                      : "border-white/10 bg-[#181B25] text-[#A1A1AA]"
                  }`}
                >
                  <span>{info.label || p.toUpperCase()}</span>
                  <Badge tone="green">Ready</Badge>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs text-[#A1A1AA]">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-none text-[#FBBF24]" />
            <div>
              Online payment checkout is currently unavailable. You can still activate VIP immediately by entering a VIP Redeem Code below.
            </div>
          </div>
        )}
      </section>

      {/* Plans Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-extrabold text-white">Choose a VIP Plan</h2>
          <Link href="/browse?vip=1" className="inline-flex items-center gap-1 text-xs font-semibold text-[#FBBF24] hover:underline">
            <Sparkles className="h-3.5 w-3.5" /> Browse VIP-Only Catalogue
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {plans.map((plan) => {
            const isPopular = plan.durationDays === 30 || plan.durationDays === 365;
            return (
              <div
                key={plan.planId}
                className={`flex flex-col rounded-2xl border p-5 ${
                  isPopular
                    ? "border-[#FBBF24]/50 bg-gradient-to-b from-[#FBBF24]/10 to-[#11131A]"
                    : "border-white/10 bg-[#11131A]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-white">{plan.name}</h3>
                  {isPopular && <Badge tone="gold">Popular</Badge>}
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="font-display text-2xl font-extrabold text-[#FBBF24]">
                    {formatPrice(plan.price, plan.currency)}
                  </span>
                  <span className="text-xs text-[#71717A]">/ {plan.durationDays}d</span>
                </div>
                <p className="mt-2 text-xs text-[#A1A1AA]">{plan.description}</p>

                <ul className="my-4 flex-1 space-y-1.5 text-[11px] text-[#D4D4D8]">
                  {plan.benefits?.vipOnlyMovies && (
                    <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> VIP-only movies</li>
                  )}
                  {plan.benefits?.vipOnlySeriesAndEpisodes && (
                    <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> VIP-only series &amp; episodes</li>
                  )}
                  {plan.benefits?.vipOnlyCategories && (
                    <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> VIP-only categories</li>
                  )}
                  {plan.benefits?.exclusiveProfileThemes && (
                    <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> Exclusive profile themes</li>
                  )}
                  {plan.benefits?.vipBadge && (
                    <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> Gold VIP profile badge</li>
                  )}
                  {(plan.benefits?.customBenefits || []).map((cb, idx) => (
                    <li key={idx} className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#10B981]" /> {cb}</li>
                  ))}
                </ul>

                <Button
                  variant={isPopular ? "gold" : "secondary"}
                  disabled={busyPlanId === plan.planId || !vipEnabled || (providersLoaded && readyProviders.length === 0)}
                  onClick={() => handleSubscribe(plan)}
                  className="w-full"
                >
                  {busyPlanId === plan.planId
                    ? "Processing…"
                    : !vipEnabled
                      ? "Unavailable"
                      : providersLoaded && readyProviders.length === 0
                        ? "Checkout Offline"
                        : isVip
                          ? "Renew / Extend"
                          : "Get VIP"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Redeem VIP Code Box */}
      <section className="rounded-2xl border border-[#FBBF24]/25 bg-[#11131A] p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Ticket className="h-4 w-4 text-[#FBBF24]" /> Have a VIP Redeem Code?
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Enter an admin-issued redeem code to unlock NovaFilm VIP features immediately on your signed-in account.
            </p>
          </div>
          <form onSubmit={handleRedeemCode} className="flex w-full max-w-md flex-wrap gap-2 sm:flex-nowrap">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#71717A]" />
              <input
                type="text"
                maxLength={32}
                value={redeemInput}
                onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                placeholder="e.g. CDVIP-9X4F-2K8A"
                className="h-9 w-full rounded-xl border border-white/15 bg-[#0A0A0D] pl-9 pr-3 font-mono text-xs uppercase text-white outline-none focus:border-[#FBBF24]"
              />
            </div>
            <Button type="submit" variant="gold" size="sm" disabled={redeeming}>
              {redeeming ? "Redeeming…" : "Claim VIP"}
            </Button>
          </form>
        </div>
      </section>

      {/* Membership & Payment History */}
      {user && (
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <History className="h-4 w-4 text-[#FBBF24]" /> Membership History
            </h2>
            {!statusData?.membershipHistory?.length ? (
              <p className="text-xs text-[#71717A]">No membership records yet.</p>
            ) : (
              <div className="space-y-2">
                {statusData.membershipHistory.map((m) => (
                  <div key={m.membershipId} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-white">{m.planName || m.planId}</strong>
                      <div className="truncate text-[11px] text-[#71717A]">
                        Source: {m.source} · Expires {new Date(m.expiresAt).toLocaleDateString()}
                      </div>
                    </div>
                    <Badge tone={m.status === "active" ? "green" : m.status === "expired" ? "orange" : "red"}>
                      {m.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <ShieldCheck className="h-4 w-4 text-[#10B981]" /> Payment History
            </h2>
            {!statusData?.paymentHistory?.length ? (
              <p className="text-xs text-[#71717A]">No payment orders yet.</p>
            ) : (
              <div className="space-y-2">
                {statusData.paymentHistory.map((p) => (
                  <div key={p.orderId} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-white">{p.planName || p.planId}</strong>
                      <div className="break-all text-[11px] text-[#71717A]">
                        {p.currency} {p.amount} · {p.provider.toUpperCase()} · {p.orderId}
                      </div>
                    </div>
                    <Badge tone={p.status === "verified" ? "green" : p.status === "refunded" || p.status === "failed" ? "red" : "orange"}>
                      {p.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </section>
      )}
    </div>
  );
}

export default function VipPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[#A1A1AA]">Loading VIP membership…</div>}>
      <VipInner />
    </Suspense>
  );
}
