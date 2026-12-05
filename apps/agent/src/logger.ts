/**
 * Minimal structured logger for the agent. Writes NDJSON to stderr so stdout
 * stays reserved for command results a caller may parse. The agent logs
 * operational events only — never secrets, never business or personal data
 * (ADR-0004: the heartbeat "never carries business or personal data").
 */
export type LogLevel = "info" | "warn" | "error";

export interface Logger {
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

function emit(level: LogLevel, event: string, fields?: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields });
  process.stderr.write(`${line}\n`);
}

export const logger: Logger = {
  info: (event, fields) => emit("info", event, fields),
  warn: (event, fields) => emit("warn", event, fields),
  error: (event, fields) => emit("error", event, fields),
};
