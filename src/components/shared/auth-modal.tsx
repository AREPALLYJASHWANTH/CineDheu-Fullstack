"use client";

import React, { useEffect, useState } from "react";
import { Cloud, Compass, Lock } from "lucide-react";
import { mapAuthError, useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { Button, Modal } from "./ui";
import { toast } from "sonner";

export function AuthModal() {
  const {
    authModal,
    openAuthModal,
    closeAuthModal,
    signInEmail,
    registerEmail,
    signInGoogle,
    resetPassword,
    appConfig
  } = useAuth();
  const { syncConsentPending, enableCloudSync, declineSyncConsent, watchlist, progress } = useLibrary();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setError("");
  }, [authModal.mode, authModal.open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (authModal.mode === "reset") {
        await resetPassword(email.trim());
        toast.success("Password reset link sent to your email.");
        closeAuthModal();
      } else if (authModal.mode === "register") {
        await registerEmail(name.trim(), email.trim(), password);
        toast.success("Account created! Verification email sent.");
        closeAuthModal();
      } else {
        await signInEmail(email.trim(), password);
        toast.success("Welcome back to NovaFilm");
        closeAuthModal();
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError("");
    setLoading(true);
    try {
      await signInGoogle();
      toast.success("Signed in with Google");
      closeAuthModal();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const googleEnabled = Boolean(appConfig?.featureFlags?.googleSignInEnabled);
  const guestAllowed = appConfig?.featureFlags?.guestBrowsing !== false;

  return (
    <>
      <Modal
        open={authModal.open}
        onClose={closeAuthModal}
        title={
          authModal.mode === "register"
            ? "Create your account"
            : authModal.mode === "reset"
              ? "Reset password"
              : "Welcome to NovaFilm"
        }
        subtitle="One Firebase identity across NovaFilm Web and Android."
      >
        {authModal.mode !== "reset" && (
          <div className="mb-4 grid grid-cols-2 rounded-xl bg-[#181B25] p-1">
            <button
              type="button"
              onClick={() => openAuthModal({ ...authModal, mode: "signin" })}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                authModal.mode === "signin" ? "bg-[#E50936] text-white" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => openAuthModal({ ...authModal, mode: "register" })}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                authModal.mode === "register" ? "bg-[#E50936] text-white" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Create account
            </button>
          </div>
        )}

        {authModal.reason && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#E50936]/30 bg-[#E50936]/10 p-3 text-xs text-[#FFB3C1]">
            <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" />
            <span>{authModal.reason}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {authModal.mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="modal-auth-name">
                Display name
              </label>
              <input
                id="modal-auth-name"
                type="text"
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white placeholder-[#71717A] focus:border-[#E50936] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="modal-auth-email">
              Email address
            </label>
            <input
              id="modal-auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white placeholder-[#71717A] focus:border-[#E50936] focus:outline-none"
            />
          </div>

          {authModal.mode !== "reset" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="modal-auth-pass">
                Password
              </label>
              <input
                id="modal-auth-pass"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white placeholder-[#71717A] focus:border-[#E50936] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-2.5 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <Button type="submit" disabled={loading} className="w-full">
            {loading
              ? "Please wait…"
              : authModal.mode === "register"
                ? "Create account"
                : authModal.mode === "reset"
                  ? "Send reset email"
                  : "Sign in"}
          </Button>
        </form>

        {authModal.mode === "signin" && (
          <div className="mt-2 text-center">
            <button
              type="button"
              onClick={() => openAuthModal({ ...authModal, mode: "reset" })}
              className="text-xs font-medium text-[#A1A1AA] hover:text-white"
            >
              Forgot password?
            </button>
          </div>
        )}

        {authModal.mode === "reset" && (
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={() => openAuthModal({ ...authModal, mode: "signin" })}
              className="text-xs font-medium text-[#A1A1AA] hover:text-white"
            >
              Back to sign in
            </button>
          </div>
        )}

        {authModal.mode !== "reset" && (
          <>
            {googleEnabled && (
              <>
                <div className="my-3 flex items-center gap-3 text-[11px] text-[#71717A]">
                  <span className="h-px flex-1 bg-white/10" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-white/10" />
                </div>
                <Button type="button" variant="secondary" onClick={handleGoogle} disabled={loading} className="w-full">
                  Continue with Google
                </Button>
              </>
            )}

            {guestAllowed && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  closeAuthModal();
                  toast.info("Continuing as Guest (read-only browsing).");
                }}
                className="mt-2 w-full"
              >
                <Compass className="h-4 w-4" /> Continue as Guest
              </Button>
            )}
          </>
        )}
      </Modal>

      <Modal
        open={syncConsentPending}
        onClose={declineSyncConsent}
        title="Merge local library with your account?"
        subtitle={`You have ${watchlist.length} watchlist items and ${progress.length} continue-watching entries on this device.`}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs text-[#A1A1AA]">
            <Cloud className="mt-0.5 h-4 w-4 flex-none text-[#FBBF24]" />
            <p className="leading-relaxed">
              Merging compares timestamps so newer entries always win and nothing in your cloud account is overwritten silently.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={declineSyncConsent}>
              Keep local only
            </Button>
            <Button variant="primary" onClick={() => enableCloudSync(true)}>
              Merge &amp; Sync
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
