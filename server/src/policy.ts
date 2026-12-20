import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { runKernelAsync } from "./kernel-spawn.ts";
import { permissionDecision } from "./tools.ts";
import { sha256, writePrivateTempFile } from "./util.ts";
import type { PermissionOption } from "./types.ts";

export type PolicySource = "rattle" | "ts";
export type PermissionPolicyResult = { allowed: boolean; always: boolean; source: PolicySource; policyHash?: string };
export type PolicyInfo = { path: string; exists: boolean; hash?: string };

const MAX_OPTIONS = 64;
const MAX_FIELD_CHARS = 512;
const MAX_REQUEST_BYTES = 32_768;

/** The TS mirror of the Rattle policy kernel for permission decisions. */
export function classifyPermissionTS(options: PermissionOption[], optionId: string | null): { allowed: boolean; always: boolean } {
  return permissionDecision(options, optionId);
}

export function resolvePolicyPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.FLEET_IDE_RATTLE_POLICY) return env.FLEET_IDE_RATTLE_POLICY;
  return path.resolve(import.meta.dirname, "../../core/build/fleet-policy");
}

export function policyInfo(env: NodeJS.ProcessEnv = process.env): PolicyInfo {
  const p = resolvePolicyPath(env);
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return { path: p, exists: false };
    return { path: p, exists: true, hash: sha256(fs.readFileSync(p)).slice(0, 16) };
  } catch {
    return { path: p, exists: false };
  }
}

function fieldOk(value: string): boolean {
  return value.length <= MAX_FIELD_CHARS && !/[\t\n\r\0]/.test(value);
}

/** Build the canonical `fleet-policy v1` line protocol, or null when input cannot be encoded losslessly. */
export function serializePolicyRequest(options: PermissionOption[], optionId: string | null): string | null {
  if (!Array.isArray(options) || options.length > MAX_OPTIONS) return null;
  const lines = ["fleet-policy v1"];
  for (const opt of options) {
    if (!opt || typeof opt !== "object") return null;
    const id = String(opt.optionId ?? "");
    const kind = String(opt.kind ?? "");
    const name = String(opt.name ?? "");
    if (!fieldOk(id) || !fieldOk(kind) || !fieldOk(name)) return null;
    // JS `\s` is wider than the Rattle parser's space/tab trim; fall back when an empty-kind option id
    // starts with such whitespace so the fallback-label path stays in parity.
    if (!kind && (/^[^\S \t]/.test(id) || /^[^\S \t]/.test(name))) return null;
    lines.push("option\t" + id + "\t" + kind + "\t" + name);
  }
  if (optionId === null || optionId === undefined || optionId === "") {
    lines.push("none");
  } else {
    if (!fieldOk(optionId)) return null;
    lines.push("choice\t" + optionId);
  }
  const text = lines.join("\n") + "\n";
  return Buffer.byteLength(text, "utf8") <= MAX_REQUEST_BYTES ? text : null;
}

function parsePolicyOutput(stdout: string): { allowed: boolean; always: boolean } | null {
  const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  if (lines[0] !== "allow" && lines[0] !== "deny") return null;
  if (lines[1] !== "always" && lines[1] !== "once") return null;
  return { allowed: lines[0] === "allow", always: lines[1] === "always" };
}

/** Decide a permission option. Runtime paths await this async bridge so a hanging kernel cannot block the daemon loop. */
export async function evaluatePermissionAsync(
  options: PermissionOption[],
  optionId: string | null,
  opts: { dir?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<PermissionPolicyResult> {
  const env = opts.env || process.env;
  const mirror = classifyPermissionTS(options, optionId);
  const info = policyInfo(env);
  if (info.exists) {
    const request = serializePolicyRequest(options, optionId);
    if (request !== null) {
      const dir = opts.dir || path.join(path.dirname(info.path), "tmp");
      let file: string | null = null;
      try {
        file = writePrivateTempFile(dir, "policy", request);
        const res = await runKernelAsync(info.path, [file], 5000);
        const parsed = res.status === 0 ? parsePolicyOutput(res.stdout || "") : null;
        if (parsed) return { ...parsed, source: "rattle", policyHash: info.hash };
      } catch {
        // fall through to the TS mirror
      } finally {
        if (file) {
          try {
            await fs.promises.unlink(file);
          } catch {
            // ignore
          }
        }
      }
    }
  }
  return { ...mirror, source: "ts" };
}

/** Synchronous helper for the parity/unit suites. Runtime paths use evaluatePermissionAsync. */
export function evaluatePermission(
  options: PermissionOption[],
  optionId: string | null,
  opts: { dir?: string; env?: NodeJS.ProcessEnv } = {},
): PermissionPolicyResult {
  const env = opts.env || process.env;
  const mirror = classifyPermissionTS(options, optionId);
  const info = policyInfo(env);
  if (info.exists) {
    const request = serializePolicyRequest(options, optionId);
    if (request !== null) {
      const dir = opts.dir || path.join(path.dirname(info.path), "tmp");
      let file: string | null = null;
      try {
        file = writePrivateTempFile(dir, "policy", request);
        const res = spawnSync(info.path, [file], { encoding: "utf8", timeout: 5000 });
        const parsed = res.status === 0 ? parsePolicyOutput(res.stdout || "") : null;
        if (parsed) return { ...parsed, source: "rattle", policyHash: info.hash };
      } catch {
        // fall through to the TS mirror
      } finally {
        if (file) {
          try {
            fs.unlinkSync(file);
          } catch {
            // ignore
          }
        }
      }
    }
  }
  return { ...mirror, source: "ts" };
}
