"use client";

import React from "react";
import { AlertTriangle, Crown, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "gold";
  size?: "sm" | "md" | "lg";
}) {
  const variants = {
    primary: "bg-[#E50936] hover:bg-[#B3062A] text-white shadow-lg shadow-[#E50936]/20",
    secondary: "bg-[#181B25] hover:bg-[#20232F] text-white border border-white/10",
    ghost: "bg-transparent hover:bg-white/10 text-[#A1A1AA] hover:text-white border border-white/10",
    danger: "bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-[#FCA5A5] border border-[#EF4444]/30",
    gold: "bg-gradient-to-r from-[#FBBF24] to-[#D97706] hover:brightness-110 text-black font-bold shadow-lg shadow-[#FBBF24]/20"
  };
  const sizes = {
    sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
    md: "h-10 px-4 text-sm rounded-xl gap-2",
    lg: "h-11 px-5 text-sm rounded-xl gap-2"
  };
  return (
    <button
      className={cn(
        "focus-ring inline-flex items-center justify-center font-semibold transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Badge({
  tone = "default",
  className,
  children
}: {
  tone?: "default" | "primary" | "gold" | "green" | "orange" | "red";
  className?: string;
  children: React.ReactNode;
}) {
  const tones = {
    default: "bg-white/10 text-[#A1A1AA] border-white/10",
    primary: "bg-[#E50936]/15 text-[#FF6B86] border-[#E50936]/30",
    gold: "bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/35",
    green: "bg-[#10B981]/15 text-[#6EE7B7] border-[#10B981]/30",
    orange: "bg-[#F59E0B]/15 text-[#FCD34D] border-[#F59E0B]/30",
    red: "bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/30"
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function VipBadge({ compact = false }: { compact?: boolean }) {
  return (
    <Badge tone="gold" className="uppercase">
      <Crown className="h-3 w-3" />
      {compact ? "VIP" : "VIP Member"}
    </Badge>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-2xl border border-white/10 bg-[#11131A] p-5", className)}>
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "max-w-lg",
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "relative w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#11131A] p-6 shadow-2xl",
          maxWidth
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="focus-ring absolute right-4 top-4 rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
        <h2 className="pr-8 font-display text-lg font-bold text-white">{title}</h2>
        {subtitle && <p className="mt-1 break-all text-xs text-[#A1A1AA]">{subtitle}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div className="animate-pulse space-y-2">
      <div className="aspect-[2/3] w-full rounded-2xl bg-[#181B25]" />
      <div className="h-3.5 w-3/4 rounded bg-[#181B25]" />
      <div className="h-3 w-1/2 rounded bg-[#11131A]" />
    </div>
  );
}

export function ErrorBanner({
  title = "Something went wrong",
  message,
  onRetry
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-[#EF4444]/30 bg-[#11131A] p-8 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#EF4444]/15 text-[#EF4444]">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="font-display text-base font-bold text-white">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[#A1A1AA]">{message}</p>
      {onRetry && (
        <Button onClick={onRetry} variant="secondary" size="sm" className="mt-4">
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </Button>
      )}
    </div>
  );
}
