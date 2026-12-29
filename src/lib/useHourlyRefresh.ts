"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const HOUR_SEC = 3600;

export function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Shared hourly live-refresh hook used by both the Studio Workbench (`/`)
 * and the AI Council & 24-Pair Scanner (`/council`).
 */
export function useHourlyRefresh(onRefresh: () => void | Promise<void>, initialEnabled = true) {
  const [autoRefresh, setAutoRefresh] = useState(initialEnabled);
  const [secondsLeft, setSecondsLeft] = useState(HOUR_SEC);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  const resetTimer = useCallback(() => {
    setSecondsLeft(HOUR_SEC);
  }, []);

  const triggerNow = useCallback(async () => {
    setSecondsLeft(HOUR_SEC);
    await onRefreshRef.current();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void onRefreshRef.current();
          return HOUR_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [autoRefresh]);

  return {
    autoRefresh,
    setAutoRefresh,
    secondsLeft,
    countdownLabel: formatCountdown(secondsLeft),
    resetTimer,
    triggerNow,
  };
}
