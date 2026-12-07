"use client";

import React from "react";
import Link from "next/link";
import { Crown, Lock, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Button } from "./ui";

export function VipUpgradeWall({
  title,
  reason,
  returnUrl
}: {
  title?: string;
  reason?: string;
  returnUrl?: string;
}) {
  const { user, openAuthModal } = useAuth();

  return (
    <div className="vip-gold-card mx-auto my-6 max-w-2xl rounded-3xl p-8 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-black shadow-xl">
        <Crown className="h-7 w-7" />
      </div>
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FBBF24]/40 bg-[#FBBF24]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FBBF24]">
        <Sparkles className="h-3 w-3" /> CineDheu VIP Exclusive
      </span>
      <h2 className="mt-3 font-display text-2xl font-extrabold text-white">
        {title ? `Unlock "${title}" with VIP` : "CineDheu VIP Membership Required"}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-[#A1A1AA]">
        {reason || "This title or stream requires an active CineDheu VIP membership. Upgrade to unlock VIP-only movies, series, episodes, and exclusive profile themes."}
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {!user ? (
          <Button
            variant="gold"
            size="lg"
            onClick={() =>
              openAuthModal({
                mode: "signin",
                reason: "Sign in first, then activate CineDheu VIP to unlock this title."
              })
            }
          >
            <Lock className="h-4 w-4" /> Sign in to Upgrade
          </Button>
        ) : (
          <Link href={returnUrl ? `/vip?returnTo=${encodeURIComponent(returnUrl)}` : "/vip"}>
            <Button variant="gold" size="lg">
              <Crown className="h-4 w-4" /> View VIP Plans &amp; Upgrade
            </Button>
          </Link>
        )}
        <Link href="/browse">
          <Button variant="secondary" size="lg">
            Browse Free Catalogue
          </Button>
        </Link>
      </div>
    </div>
  );
}
