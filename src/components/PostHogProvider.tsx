"use client";

import { useEffect } from "react";
import posthog from "posthog-js";

const POSTHOG_KEY =
  process.env.NEXT_PUBLIC_POSTHOG_KEY ||
  "phc_woJ9RhBpkZC6RfysoqVfrqRz7yh3du2VmD8zcRrfDsqx";
const POSTHOG_HOST =
  process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!posthog.__loaded) {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        person_profiles: "identified_only",
        capture_pageview: true,
        capture_pageleave: true,
        autocapture: true,
        session_recording: {
          maskAllInputs: false,
        },
      });
      posthog.register({ app: "ces-energy-workbench" });
    }
  }, []);

  return <>{children}</>;
}

export function trackEvent(
  eventName: string,
  properties?: Record<string, unknown>
) {
  if (typeof window === "undefined") return;
  try {
    posthog.capture(eventName, properties);
  } catch {
    // Ignore analytics errors so app UX is never affected
  }
}
