/**
 * Thin wrapper over `child_process.execFile` for calling `docker`, `psql`,
 * `pg_dump`, `wal-g` and `caddy` with an argv array (never a shell string, so
 * there is no shell-injection surface). Secrets are passed through the
 * environment, never on the command line where `ps` could read them.
 */
import { execFile } from "node:child_process";

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  /** Extra environment entries (merged over `process.env`). */
  env?: Record<string, string>;
  /** Working directory. */
  cwd?: string;
  /** Max buffer for captured output (default 16 MiB). */
  maxBuffer?: number;
}

export class ExecError extends Error {
  constructor(
    readonly file: string,
    readonly args: readonly string[],
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(`${file} ${args.join(" ")} exited with ${code ?? "signal"}: ${stderr.trim()}`);
    this.name = "ExecError";
  }
}

/** The surface the command layer depends on, so tests can inject a fake runner. */
export type Runner = (file: string, args: string[], opts?: ExecOptions) => Promise<ExecResult>;

export const execFileAsync: Runner = (file, args, opts = {}) =>
  new Promise<ExecResult>((resolve, reject) => {
    execFile(
      file,
      args,
      {
        env: opts.env ? { ...process.env, ...opts.env } : process.env,
        cwd: opts.cwd,
        maxBuffer: opts.maxBuffer ?? 16 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const code =
            typeof (err as { code?: unknown }).code === "number"
              ? (err as { code: number }).code
              : null;
          reject(new ExecError(file, args, code, stderr));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
