import * as vscode from "vscode";
import { QuotaService } from "./core/quotaService";
import { StatusBarManager } from "./ui/statusBar";
import { logger } from "./utils/logger";
import { QuotaInfo } from "./utils/types";
import { formatPercent, formatReset } from "./utils/format";
import {
  ensureChromiumAvailable,
  setExtensionPath,
} from "./utils/chromiumService";

let quotaService: QuotaService | null = null;
let statusBarManager: StatusBarManager | null = null;
let refreshTimer: NodeJS.Timeout | null = null;
let currentQuota: QuotaInfo | null = null;
let isFetching: boolean = false;
let lastFetchTime: number = 0;
let configChangeTimeout: NodeJS.Timeout | undefined = undefined;
const MIN_FETCH_INTERVAL = 10000;

export function activate(context: vscode.ExtensionContext) {
  logger.init(context);

  setExtensionPath(context.extensionPath);
  logger.debug("Extension", `Extension path: ${context.extensionPath}`);

  logger.section("Extension", "Claude Quota Tracker Activating");
  logger.info("Extension", `VS Code Version: ${vscode.version}`);
  logger.info(
    "Extension",
    `Extension activating at: ${new Date().toISOString()}`,
  );

  statusBarManager = new StatusBarManager();
  context.subscriptions.push(statusBarManager);

  const config = vscode.workspace.getConfiguration("claudeQuota");
  const sessionKey = config.get<string>("sessionKey", "");
  const organizationId = config.get<string>("organizationId", "");
  const usagePeriod = config.get<"5-hour" | "7-day">("usagePeriod", "5-hour");

  logger.info("Extension", "Creating QuotaService");
  quotaService = new QuotaService(sessionKey, organizationId);
  quotaService.setUsagePeriod(usagePeriod);
  logger.info("Extension", "QuotaService created");

  const refreshCommand = vscode.commands.registerCommand(
    "claudeQuota.refresh",
    async () => {
      await refreshQuota();
    },
  );

  const showDetailsCommand = vscode.commands.registerCommand(
    "claudeQuota.showDetails",
    () => {
      showQuotaDetails();
    },
  );

  const showLogsCommand = vscode.commands.registerCommand(
    "claudeQuota.showLogs",
    () => {
      logger.info("Extension", "Opening debug log panel");
      logger.show();
      vscode.window.showInformationMessage("Debug log panel opened");
    },
  );

  context.subscriptions.push(
    refreshCommand,
    showDetailsCommand,
    showLogsCommand,
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("claudeQuota")) {
        return;
      }

      clearTimeout(configChangeTimeout);
      configChangeTimeout = setTimeout(() => {
        handleConfigurationChange();
        configChangeTimeout = undefined;
      }, 500);
    }),
  );

  // Show status bar with N/A initially
  statusBarManager.updateQuota(null);
  statusBarManager.show();

  setImmediate(async () => {
    const chromiumAvailable = await ensureChromiumAvailable(vscode);

    setupAutoRefresh();

    if (sessionKey && organizationId && chromiumAvailable) {
      setTimeout(() => {
        refreshQuota().catch((err) => {
          logger.error("Extension", "Initial quota fetch failed", err);
        });
      }, 2000);
    } else if (!chromiumAvailable) {
      logger.warn(
        "Extension",
        "Chromium not available, skipping initial quota fetch",
      );
      statusBarManager?.showError(vscode.l10n.t("Chromium required"));
    }
  });

  logger.info("Extension", "Claude Quota Tracker activated successfully");
}

async function refreshQuota() {
  if (!quotaService || !statusBarManager) {
    return;
  }

  // Prevent concurrent fetches
  if (isFetching) {
    logger.debug("Quota", "Fetch already in progress, skipping...");
    return;
  }

  // Rate limit: prevent fetches within MIN_FETCH_INTERVAL
  const now = Date.now();
  if (now - lastFetchTime < MIN_FETCH_INTERVAL) {
    const waitTime = Math.ceil(
      (MIN_FETCH_INTERVAL - (now - lastFetchTime)) / 1000,
    );
    logger.debug("Quota", `Rate limited: please wait ${waitTime} more seconds`);
    return;
  }

  const config = vscode.workspace.getConfiguration("claudeQuota");
  const sessionKey = config.get<string>("sessionKey", "");
  const organizationId = config.get<string>("organizationId", "");

  if (!sessionKey || !organizationId) {
    statusBarManager.updateQuota(null);
    return;
  }

  if (!(await ensureChromiumAvailable(vscode))) {
    statusBarManager.showError(vscode.l10n.t("Chromium required"));
    logger.error("Quota", "Chromium not available, cannot fetch quota");
    return;
  }

  try {
    isFetching = true;
    statusBarManager.showLoading();
    logger.debug("Quota", "Fetching quota data...");
    currentQuota = await quotaService.fetchQuota();
    lastFetchTime = Date.now();
    logger.debug("Quota", "Quota data received", {
      usage: currentQuota?.usage,
      limit: currentQuota?.limit,
      percentage: currentQuota?.percentage,
    });
    statusBarManager.updateQuota(currentQuota);
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";
    logger.error("Quota", "Error fetching quota", error);
    statusBarManager.showError(
      vscode.l10n.t("Failed to fetch quota: {0}", errorMessage),
    );
    vscode.window.showErrorMessage(
      vscode.l10n.t(
        "Claude Quota: {0}. Please check your credentials in settings.",
        errorMessage,
      ),
    );
  } finally {
    isFetching = false;
  }
}

function openSettings() {
  vscode.commands.executeCommand("workbench.action.openSettings", "claudeQuota");
}

function showQuotaDetails() {
  const config = vscode.workspace.getConfiguration("claudeQuota");
  const sessionKey = config.get<string>("sessionKey", "");
  const organizationId = config.get<string>("organizationId", "");

  const configure = vscode.l10n.t("Configure");
  const refresh = vscode.l10n.t("Refresh");
  const settings = vscode.l10n.t("Open Settings");

  if (!sessionKey || !organizationId) {
    vscode.window
      .showInformationMessage(
        vscode.l10n.t(
          "Claude.ai credentials not configured. Would you like to set them now?",
        ),
        configure,
      )
      .then((selection) => {
        if (selection === configure) {
          openSettings();
        }
      });
    return;
  }

  if (!currentQuota) {
    vscode.window
      .showInformationMessage(
        vscode.l10n.t(
          'No quota data available. Click "Refresh" to fetch the latest data.',
        ),
        refresh,
      )
      .then((selection) => {
        if (selection === refresh) {
          refreshQuota();
        }
      });
    return;
  }

  // The API only returns a utilization percentage per window (no request
  // counts), so show that rather than "requests" figures.
  const lines: string[] = [];
  const windows = [
    { label: vscode.l10n.t("5-Hour Window"), data: currentQuota.fiveHour },
    { label: vscode.l10n.t("7-Day Window"), data: currentQuota.sevenDay },
  ];
  for (const { label, data } of windows) {
    if (!data) {
      continue;
    }
    lines.push(
      vscode.l10n.t(
        "{0}: {1} used ({2} remaining)",
        label,
        formatPercent(data.utilization),
        formatPercent(Math.max(0, 100 - data.utilization)),
      ),
      vscode.l10n.t("Resets: {0}", formatReset(data.resets_at)),
      "",
    );
  }

  // Regular notifications render on a single line; a modal dialog keeps
  // the line breaks of its `detail` text.
  vscode.window
    .showInformationMessage(
      vscode.l10n.t("Claude Usage"),
      { modal: true, detail: lines.join("\n").trim() },
      refresh,
      settings,
    )
    .then((selection) => {
      if (selection === refresh) {
        refreshQuota();
      } else if (selection === settings) {
        openSettings();
      }
    });
}

function handleConfigurationChange() {
  logger.info("Config", "Configuration changed, reloading...");
  const config = vscode.workspace.getConfiguration("claudeQuota");
  const sessionKey = config.get<string>("sessionKey", "");
  const organizationId = config.get<string>("organizationId", "");
  const showInStatusBar = config.get<boolean>("showInStatusBar", true);
  const usagePeriod = config.get<"5-hour" | "7-day">("usagePeriod", "5-hour");

  logger.debug("Config", "New configuration", {
    hasSessionKey: !!sessionKey,
    hasOrganizationId: !!organizationId,
    showInStatusBar,
    usagePeriod,
  });

  if (quotaService) {
    quotaService.updateCredentials(sessionKey, organizationId);
    quotaService.setUsagePeriod(usagePeriod);
  }

  if (statusBarManager) {
    if (showInStatusBar) {
      statusBarManager.show();
    } else {
      statusBarManager.hide();
    }
  }

  // Always setup auto-refresh (it clears existing timer to prevent duplicates)
  setupAutoRefresh();

  // Trigger refresh - rate limiting will prevent excessive calls
  logger.debug("Config", "Triggering quota refresh");
  refreshQuota();
}

function setupAutoRefresh() {
  // Clear any existing timer first
  if (refreshTimer) {
    logger.debug("AutoRefresh", "Clearing existing auto-refresh timer");
    clearInterval(refreshTimer);
    refreshTimer = null;
  }

  const config = vscode.workspace.getConfiguration("claudeQuota");
  const refreshInterval = config.get<number>("refreshInterval", 300000);

  // Don't set up auto-refresh if interval is less than minimum or disabled
  if (refreshInterval <= 0) {
    logger.debug("AutoRefresh", "Auto-refresh disabled (interval <= 0)");
    return;
  }

  // Ensure refresh interval is at least MIN_FETCH_INTERVAL
  if (refreshInterval < MIN_FETCH_INTERVAL) {
    logger.warn(
      "AutoRefresh",
      `Refresh interval (${refreshInterval}ms) is less than minimum (${MIN_FETCH_INTERVAL}ms). Auto-refresh disabled.`,
    );
    return;
  }

  logger.debug(
    "AutoRefresh",
    `Setting up auto-refresh with interval: ${refreshInterval}ms (${refreshInterval / 1000}s)`,
  );

  refreshTimer = setInterval(() => {
    logger.debug("AutoRefresh", "Auto-refresh triggered");
    refreshQuota();
  }, refreshInterval);
}

export async function deactivate() {
  logger.info("Extension", "Claude Quota Tracker deactivating...");

  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }

  if (configChangeTimeout) {
    clearTimeout(configChangeTimeout);
    configChangeTimeout = undefined;
  }

  if (quotaService) {
    await quotaService.dispose();
  }

  logger.info("Extension", "Claude Quota Tracker deactivated");
}
