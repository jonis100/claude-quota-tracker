import * as vscode from "vscode";

/**
 * Locale used for dates and numbers: follows VS Code's display language
 * (e.g. "fr", "en", "de"), falling back to the runtime default if Intl
 * doesn't support it. The time zone is always the OS local time zone.
 */
const locale = ((): string | undefined => {
  try {
    const lang = vscode.env.language;
    return Intl.DateTimeFormat.supportedLocalesOf([lang]).length > 0
      ? lang
      : undefined;
  } catch {
    return undefined;
  }
})();

/** The display language can't change without a window reload: computed once. */
function getLocale(): string | undefined {
  return locale;
}

/** Formats a percentage with the user's locale, e.g. "42.5%" / "42,5 %". */
export function formatPercent(value: number, fractionDigits = 1): string {
  return new Intl.NumberFormat(getLocale(), {
    style: "percent",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value / 100);
}

/** Formats a short absolute date-time, e.g. "Mon 11/30, 2:05 PM" / "lun. 30/11 14:05". */
export function formatDateTime(date: Date): string {
  return date.toLocaleString(getLocale(), {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Formats a short local time, e.g. "2:05 PM" / "14:05". */
export function formatTime(date: Date): string {
  return date.toLocaleTimeString(getLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Formats a duration until `date`, e.g. "2h 13m", "3d 4h", "12m". */
export function formatTimeUntil(date: Date, now: number = Date.now()): string {
  const totalMinutes = Math.max(0, Math.round((date.getTime() - now) / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return vscode.l10n.t("{0}d {1}h", days, hours);
  }
  if (hours > 0) {
    return vscode.l10n.t("{0}h {1}m", hours, String(minutes).padStart(2, "0"));
  }
  return vscode.l10n.t("{0}m", minutes);
}

/**
 * "Mon 11/30, 2:05 PM (in 2h 13m)" — or "unknown" for a missing or invalid
 * date (the API returns `resets_at: null` for an idle window).
 */
export function formatReset(resetsAt: string | null | undefined): string {
  const date = resetsAt ? new Date(resetsAt) : null;
  if (!date || isNaN(date.getTime())) {
    return vscode.l10n.t("unknown");
  }
  if (date.getTime() <= Date.now()) {
    return vscode.l10n.t("{0} (imminent)", formatDateTime(date));
  }
  return vscode.l10n.t(
    "{0} (in {1})",
    formatDateTime(date),
    formatTimeUntil(date),
  );
}
