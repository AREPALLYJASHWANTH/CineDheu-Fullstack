"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User
} from "firebase/auth";
import { collection, doc, onSnapshot, orderBy, query, limit } from "firebase/firestore";
import { getFirebaseClientAuth, getFirebaseClientDb } from "@/lib/firebase/client";
import type { EvaluatedMembership } from "@/services/vip/entitlements";
import type { PublicAppConfig } from "@/services/maintenance";
import { CSRF_COOKIE_NAME } from "@/lib/constants";
import { toIsoStringSafe } from "@/lib/utils";
import { toast } from "sonner";

export interface UserNotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  version?: string;
  channel?: string;
  downloadUrl?: string;
  releaseNotes?: string;
  link?: string;
  vipEvent?: string;
  read: boolean;
  createdAt: string | null;
}

export interface AuthModalState {
  open: boolean;
  mode: "signin" | "register" | "reset";
  reason?: string;
  onSuccess?: () => void;
}

interface AuthContextValue {
  user: User | null;
  authResolved: boolean;
  role: "user" | "admin";
  isAdmin: boolean;
  vip: EvaluatedMembership | null;
  isVip: boolean;
  notifications: UserNotificationItem[];
  unreadCount: number;
  appConfig: Partial<PublicAppConfig> | null;
  maintenanceActive: boolean;
  viewAsUser: boolean;
  setViewAsUser: (val: boolean) => void;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  refreshSessionAndVip: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (name: string, email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  authModal: AuthModalState;
  openAuthModal: (opts?: Partial<Omit<AuthModalState, "open">>) => void;
  closeAuthModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : "";
}

export function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || "";
  const map: Record<string, string> = {
    "auth/invalid-email": "That email address is not valid.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/user-not-found": "No account was found with that email.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/email-already-in-use": "An account already exists with that email.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    "auth/popup-closed-by-user": "Google sign-in was cancelled.",
    "auth/popup-blocked": "Google popup was blocked. Allow popups and try again.",
    "auth/operation-not-allowed": "This sign-in provider is not enabled in Firebase Authentication.",
    "auth/network-request-failed": "Network error. Check your connection and try again."
  };
  return map[code] || (err instanceof Error ? err.message : "Authentication failed.");
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [role, setRole] = useState<"user" | "admin">("user");
  const [vip, setVip] = useState<EvaluatedMembership | null>(null);
  const [notifications, setNotifications] = useState<UserNotificationItem[]>([]);
  const [appConfig, setAppConfig] = useState<Partial<PublicAppConfig> | null>(null);
  const [viewAsUser, setViewAsUser] = useState(false);
  const [authModal, setAuthModal] = useState<AuthModalState>({ open: false, mode: "signin" });
  const pendingSuccessRef = useRef<(() => void) | undefined>(undefined);

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      const auth = getFirebaseClientAuth();
      const currentUser = auth.currentUser;
      if (currentUser) {
        try {
          const token = await currentUser.getIdToken();
          if (token) headers.set("Authorization", `Bearer ${token}`);
        } catch {
          // fallback to cookie if available
        }
      }
      const csrf = readCookie(CSRF_COOKIE_NAME);
      if (csrf && !headers.has("x-csrf-token")) {
        headers.set("x-csrf-token", csrf);
      }
      return fetch(input, { ...init, headers, credentials: "same-origin" });
    },
    []
  );

  const fetchMaintenanceStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/app/status", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as Partial<PublicAppConfig>;
        setAppConfig((prev) => ({ ...(prev || {}), ...data }));
      }
    } catch {
      // ignore transient offline error
    }
  }, []);

  const syncUserAccountAndVip = useCallback(
    async (fbUser: User | null) => {
      if (!fbUser) {
        setRole("user");
        setVip(null);
        setNotifications([]);
        return;
      }
      try {
        const tokenRes = await fbUser.getIdTokenResult(true);
        const claims = tokenRes.claims || {};
        const isAdm = claims.admin === true || claims.role === "admin";
        setRole(isAdm ? "admin" : "user");

        // Exchange token for HttpOnly session cookie (best-effort; Bearer token always works too)
        await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: tokenRes.token }),
          credentials: "same-origin"
        }).catch(() => {});

        // Ensure profile exists on server/Firestore
        await fetch("/api/user/profile", {
          headers: { Authorization: `Bearer ${tokenRes.token}` }
        }).catch(() => {});

        const vipRes = await fetch("/api/user/vip/status", {
          headers: { Authorization: `Bearer ${tokenRes.token}` },
          cache: "no-store"
        });
        if (vipRes.ok) {
          const vipData = (await vipRes.json()) as EvaluatedMembership;
          setVip(vipData);
        }
      } catch {
        // tolerate network/admin-sdk-unconfigured in dev
      }
    },
    []
  );

  const refreshSessionAndVip = useCallback(async () => {
    const auth = getFirebaseClientAuth();
    await syncUserAccountAndVip(auth.currentUser);
    await fetchMaintenanceStatus();
  }, [syncUserAccountAndVip, fetchMaintenanceStatus]);

  useEffect(() => {
    fetchMaintenanceStatus();
    const onFocus = () => {
      fetchMaintenanceStatus();
    };
    window.addEventListener("focus", onFocus);

    let unsubConfig: (() => void) | null = null;
    try {
      const db = getFirebaseClientDb();
      unsubConfig = onSnapshot(
        doc(db, "appConfig", "public"),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Record<string, unknown>;
            setAppConfig((prev) => ({
              ...(prev || {}),
              ...(d as Partial<PublicAppConfig>),
              expectedReopenAt: toIsoStringSafe(d.expectedReopenAt),
              updatedAt: toIsoStringSafe(d.updatedAt)
            }));
          }
        },
        () => {}
      );
    } catch {
      // fallback to polling /api/app/status
    }

    const auth = getFirebaseClientAuth();
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      await syncUserAccountAndVip(fbUser);
      setAuthResolved(true);
      if (fbUser && pendingSuccessRef.current) {
        const fn = pendingSuccessRef.current;
        pendingSuccessRef.current = undefined;
        setTimeout(() => fn(), 50);
      }
    });

    return () => {
      window.removeEventListener("focus", onFocus);
      unsubConfig?.();
      unsubAuth();
    };
  }, [fetchMaintenanceStatus, syncUserAccountAndVip]);

  // Subscribe to user notifications
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }
    let unsub: (() => void) | null = null;
    try {
      const db = getFirebaseClientDb();
      const q = query(
        collection(db, "users", user.uid, "notifications"),
        orderBy("createdAt", "desc"),
        limit(50)
      );
      unsub = onSnapshot(
        q,
        (snap) => {
          setNotifications(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                title: String(data.title || ""),
                message: String(data.message || ""),
                type: String(data.type || "announcement"),
                version: String(data.version || ""),
                channel: String(data.channel || ""),
                downloadUrl: String(data.downloadUrl || ""),
                releaseNotes: String(data.releaseNotes || ""),
                link: String(data.link || ""),
                vipEvent: String(data.vipEvent || ""),
                read: Boolean(data.read),
                createdAt: toIsoStringSafe(data.createdAt)
              };
            })
          );
        },
        async () => {
          // Fallback to server API if client Firestore query fails
          try {
            const res = await authFetch("/api/user/notifications");
            if (res.ok) {
              const json = (await res.json()) as { notifications?: UserNotificationItem[] };
              setNotifications(json.notifications || []);
            }
          } catch {
            // ignore offline/fallback error
          }
        }
      );
    } catch {
      // ignore
    }
    return () => unsub?.();
  }, [user, authFetch]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseClientAuth();
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const registerEmail = useCallback(async (name: string, email: string, password: string) => {
    const auth = getFirebaseClientAuth();
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (cred.user) {
      await updateProfile(cred.user, { displayName: name }).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});
    }
  }, []);

  const signInGoogle = useCallback(async () => {
    const auth = getFirebaseClientAuth();
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const auth = getFirebaseClientAuth();
    await sendPasswordResetEmail(auth, email);
  }, []);

  const signOut = useCallback(async () => {
    const auth = getFirebaseClientAuth();
    await authFetch("/api/auth/session", { method: "DELETE" }).catch(() => {});
    await fbSignOut(auth);
    setViewAsUser(false);
    toast.success("Signed out");
  }, [authFetch]);

  const openAuthModal = useCallback((opts?: Partial<Omit<AuthModalState, "open">>) => {
    pendingSuccessRef.current = opts?.onSuccess;
    setAuthModal({
      open: true,
      mode: opts?.mode || "signin",
      reason: opts?.reason,
      onSuccess: opts?.onSuccess
    });
  }, []);

  const closeAuthModal = useCallback(() => {
    pendingSuccessRef.current = undefined;
    setAuthModal((s) => ({ ...s, open: false }));
  }, []);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const isAdmin = role === "admin" && !viewAsUser;
  const isVip = Boolean(vip?.isVip) || (role === "admin" && !viewAsUser);
  const maintenanceActive = Boolean(appConfig?.maintenanceMode);

  const value: AuthContextValue = {
    user,
    authResolved,
    role,
    isAdmin,
    vip,
    isVip,
    notifications,
    unreadCount,
    appConfig,
    maintenanceActive,
    viewAsUser,
    setViewAsUser,
    authFetch,
    refreshSessionAndVip,
    signInEmail,
    registerEmail,
    signInGoogle,
    resetPassword,
    signOut,
    authModal,
    openAuthModal,
    closeAuthModal
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
