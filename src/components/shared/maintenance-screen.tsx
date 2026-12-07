"use client";

import React, { useState } from "react";
import { Calendar, RefreshCw, Settings, Shield } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Button } from "./ui";
import { toast } from "sonner";

export interface MaintenanceScreenProps {
  appName?: string;
  headline?: string;
  message?: string;
  statusNote?: string;
  expectedReopenAt?: string | null;
  supportEmail?: string;
  isAdminPreview?: boolean;
}

export function MaintenanceScreen({
  appName,
  headline,
  message,
  statusNote,
  expectedReopenAt,
  supportEmail,
  isAdminPreview = false
}: MaintenanceScreenProps = {}) {
  const { appConfig, refreshSessionAndVip, openAuthModal } = useAuth();
  const [checking, setChecking] = useState(false);

  const effectiveHeadline = headline ?? appConfig?.maintenanceHeadline ?? "Scheduled Maintenance";
  const effectiveMessage =
    message ??
    appConfig?.maintenanceMessage ??
    `${appName || appConfig?.appName || "NovaFilm"} is undergoing scheduled maintenance. Please check back soon.`;
  const effectiveStatusNote = statusNote ?? appConfig?.maintenanceStatusNote ?? "";
  const effectiveReopenAt = expectedReopenAt !== undefined ? expectedReopenAt : appConfig?.expectedReopenAt;
  const effectiveSupportEmail = supportEmail ?? appConfig?.supportEmail ?? "";

  const handleRetry = async () => {
    if (isAdminPreview) {
      toast.info("This is an admin live preview of the maintenance screen.");
      return;
    }
    setChecking(true);
    try {
      await refreshSessionAndVip();
      const statusRes = await fetch("/api/app/status", { cache: "no-store" });
      const statusJson = await statusRes.json().catch(() => null);
      if (statusJson?.maintenanceMode ?? appConfig?.maintenanceMode) {
        toast.info("Maintenance mode is still active. Please check back shortly.");
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={`flex ${isAdminPreview ? "min-h-[420px]" : "min-h-[85vh]"} items-center justify-center px-4 py-12`}>
      <div className="w-full max-w-lg rounded-3xl border border-[#F59E0B]/30 bg-[#11131A] p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FF2D55] to-[#B3062A] text-white shadow-lg">
          <Settings className="h-7 w-7 animate-spin" style={{ animationDuration: "8s" }} />
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/35 bg-[#F59E0B]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FCD34D]">
          {effectiveHeadline}
        </span>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-white md:text-3xl">
          We&apos;ll be right back
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">{effectiveMessage}</p>
        {effectiveStatusNote && <p className="mt-2 text-xs text-[#71717A]">{effectiveStatusNote}</p>}
        {effectiveReopenAt && (
          <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#181B25] px-4 py-2 text-xs text-white">
            <Calendar className="h-3.5 w-3.5 text-[#FBBF24]" />
            <span>Expected reopening: {new Date(effectiveReopenAt).toLocaleString()}</span>
          </div>
        )}
        {effectiveSupportEmail && (
          <p className="mt-2 text-xs text-[#A1A1AA]">Support: {effectiveSupportEmail}</p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={handleRetry} disabled={checking}>
            <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Checking…" : "Retry"}
          </Button>
          {!isAdminPreview && (
            <Button
              variant="secondary"
              onClick={() =>
                openAuthModal({
                  mode: "signin",
                  reason: "Administrator sign-in remains open during maintenance."
                })
              }
            >
              <Shield className="h-4 w-4" /> Administrator sign in
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
