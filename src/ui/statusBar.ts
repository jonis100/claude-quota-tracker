import * as vscode from "vscode";
import { QuotaInfo } from "../utils/types";
import { formatPercent, formatReset, formatTime } from "../utils/format";

export class StatusBarManager {
  private statusBarItem: vscode.StatusBarItem;

  constructor() {
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100,
    );
    this.statusBarItem.command = "claudeQuota.showDetails";
  }

  updateQuota(quota: QuotaInfo | null) {
    if (!quota) {
      this.statusBarItem.text = `$(cloud-download) Claude: ${vscode.l10n.t("N/A")}`;
      this.statusBarItem.tooltip = vscode.l10n.t("Click to configure credentials");
      this.statusBarItem.backgroundColor = undefined;
      this.statusBarItem.show();
      return;
    }

    const config = vscode.workspace.getConfiguration("claudeQuota");
    const usagePeriod = config.get<"5-hour" | "7-day">("usagePeriod", "5-hour");
    let statusText = "$(pulse) Claude:";
    let displayUtilization = 0;

    if (usagePeriod === "5-hour") {
      if (quota.fiveHour) {
        const fiveHourPct = formatPercent(quota.fiveHour.utilization, 0);
        const barLength = 10;
        const filled = Math.round(
          (quota.fiveHour.utilization / 100) * barLength,
        );
        const empty = barLength - filled;
        const bar = "█".repeat(filled) + "░".repeat(empty);
        statusText += ` ${vscode.l10n.t("5h")} ${bar} ${fiveHourPct}`;
        displayUtilization = quota.fiveHour.utilization;
      }
      if (quota.sevenDay) {
        const sevenDayPct = formatPercent(quota.sevenDay.utilization, 0);
        statusText += ` | ${vscode.l10n.t("7d")} ${sevenDayPct}`;
      }
    } else {
      if (quota.sevenDay) {
        const sevenDayPct = formatPercent(quota.sevenDay.utilization, 0);
        const barLength = 10;
        const filled = Math.round(
          (quota.sevenDay.utilization / 100) * barLength,
        );
        const empty = barLength - filled;
        const bar = "█".repeat(filled) + "░".repeat(empty);
        statusText += ` ${vscode.l10n.t("7d")} ${bar} ${sevenDayPct}`;
        displayUtilization = quota.sevenDay.utilization;
      }
      if (quota.fiveHour) {
        const fiveHourPct = formatPercent(quota.fiveHour.utilization, 0);
        statusText += ` | ${vscode.l10n.t("5h")} ${fiveHourPct}`;
      }
    }

    this.statusBarItem.text = statusText;

    const tooltipLines = [`**${vscode.l10n.t("Claude Usage")}**`, ""];

    if (quota.fiveHour) {
      tooltipLines.push(
        vscode.l10n.t(
          "5-Hour Window: {0}",
          `**${formatPercent(quota.fiveHour.utilization)}**`,
        ),
        vscode.l10n.t("Resets: {0}", formatReset(quota.fiveHour.resets_at)),
        "",
      );
    }

    if (quota.sevenDay) {
      tooltipLines.push(
        vscode.l10n.t(
          "7-Day Window: {0}",
          `**${formatPercent(quota.sevenDay.utilization)}**`,
        ),
        vscode.l10n.t("Resets: {0}", formatReset(quota.sevenDay.resets_at)),
        "",
      );
    }

    tooltipLines.push(
      `_${vscode.l10n.t("Updated at {0} — click for details", formatTime(new Date()))}_`,
    );

    // In Markdown a single "\n" is collapsed into a space; a trailing
    // double space ("  \n") forces a hard line break.
    this.statusBarItem.tooltip = new vscode.MarkdownString(
      tooltipLines.join("  \n"),
    );

    const warningThreshold = config.get<number>("warningThreshold", 80);

    if (displayUtilization >= 95) {
      this.statusBarItem.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.errorBackground",
      );
    } else if (displayUtilization >= warningThreshold) {
      this.statusBarItem.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.warningBackground",
      );
    } else {
      this.statusBarItem.backgroundColor = undefined;
    }

    this.statusBarItem.show();
  }

  showError(message: string) {
    this.statusBarItem.text = `$(alert) Claude: ${vscode.l10n.t("Error")}`;
    this.statusBarItem.tooltip = message;
    this.statusBarItem.backgroundColor = new vscode.ThemeColor(
      "statusBarItem.errorBackground",
    );
    this.statusBarItem.show();
  }

  showLoading() {
    this.statusBarItem.text = `$(sync~spin) Claude: ${vscode.l10n.t("Loading...")}`;
    this.statusBarItem.tooltip = vscode.l10n.t("Fetching quota information...");
    this.statusBarItem.backgroundColor = undefined;
    this.statusBarItem.show();
  }

  hide() {
    this.statusBarItem.hide();
  }

  show() {
    this.statusBarItem.show();
  }

  dispose() {
    this.statusBarItem.dispose();
  }
}
