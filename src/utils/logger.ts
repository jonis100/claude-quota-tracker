import * as vscode from "vscode";

// Upper-case member names are printed as-is in log lines.
/* eslint-disable @typescript-eslint/naming-convention */
export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}
/* eslint-enable @typescript-eslint/naming-convention */

class Logger {
  private outputChannel: vscode.OutputChannel | null = null;
  private logLevel: LogLevel = LogLevel.DEBUG;
  private prefix = "[ClaudeQuota]";

  init(context?: vscode.ExtensionContext) {
    if (!this.outputChannel) {
      this.outputChannel = vscode.window.createOutputChannel(
        "Claude Quota Tracker",
      );
      if (context) {
        context.subscriptions.push(this.outputChannel);
      }
    }
  }

  setLevel(level: LogLevel) {
    this.logLevel = level;
  }

  show() {
    this.outputChannel?.show();
  }

  private log(
    level: LogLevel,
    category: string,
    message: string,
    ...args: unknown[]
  ) {
    if (level < this.logLevel) {
      return;
    }

    const timestamp = new Date().toISOString();
    const levelStr = LogLevel[level].padEnd(5);
    const formatted = `${timestamp} ${levelStr} ${this.prefix}[${category}] ${message}`;

    const consoleMethod =
      level === LogLevel.ERROR
        ? console.error
        : level === LogLevel.WARN
          ? console.warn
          : console.log;
    if (args.length > 0) {
      consoleMethod(formatted, ...args);
    } else {
      consoleMethod(formatted);
    }

    if (this.outputChannel) {
      if (args.length > 0) {
        const argsStr = args
          .map((arg) => {
            if (typeof arg === "object") {
              try {
                return JSON.stringify(arg, null, 2);
              } catch {
                return String(arg);
              }
            }
            return String(arg);
          })
          .join(" ");
        this.outputChannel.appendLine(`${formatted} ${argsStr}`);
      } else {
        this.outputChannel.appendLine(formatted);
      }
    }
  }

  debug(category: string, message: string, ...args: unknown[]) {
    this.log(LogLevel.DEBUG, category, message, ...args);
  }

  info(category: string, message: string, ...args: unknown[]) {
    this.log(LogLevel.INFO, category, message, ...args);
  }

  warn(category: string, message: string, ...args: unknown[]) {
    this.log(LogLevel.WARN, category, message, ...args);
  }

  error(category: string, message: string, ...args: unknown[]) {
    this.log(LogLevel.ERROR, category, message, ...args);
  }

  section(category: string, title: string) {
    const divider = "=".repeat(60);
    this.debug(category, divider);
    this.debug(category, title);
    this.debug(category, divider);
  }

  timeStart(label: string): () => void {
    const start = Date.now();
    this.debug("PERF", `Timer started: ${label}`);
    return () => {
      const elapsed = Date.now() - start;
      this.debug("PERF", `Timer ended: ${label} (${elapsed}ms)`);
    };
  }
}

export const logger = new Logger();
