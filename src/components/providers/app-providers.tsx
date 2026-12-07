"use client";

import React, { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/client/auth-context";
import { LibraryProvider } from "@/lib/client/library-store";
import { AuthModal } from "@/components/shared/auth-modal";
import { DheuAiWidget } from "@/components/shared/dheu-ai-modal";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 2 * 60 * 1000,
            retry: 1
          }
        }
      })
  );

  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LibraryProvider>
          {children}
          <AuthModal />
          <DheuAiWidget />
          <Toaster
            theme="dark"
            position="bottom-center"
            toastOptions={{
              style: {
                background: "#11131A",
                border: "1px solid rgba(255,255,255,0.14)",
                color: "#FFFFFF"
              }
            }}
          />
        </LibraryProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
