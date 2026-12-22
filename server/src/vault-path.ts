// Where his notes live: the saved setting, else FLEET_IDE_VAULT, else ~/Work/vault.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, isSecretWorkspaceRoot } from "./util.ts";

export type VaultPathSource = "setting" | "env" | "default";

export type VaultPathSelection = { path: string; source: VaultPathSource };

export type VaultSettings = {
  vaultPath: string;
  defaultVaultPath: string;
  source: VaultPathSource;
};

function vaultError(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export function defaultVaultPath(home: string = os.homedir()): string {
  return path.join(home, "Work", "vault");
}

function expandConfiguredPath(raw: string): string {
  const expanded = expandHome(raw);
  return path.isAbsolute(expanded) ? path.resolve(expanded) : expanded;
}

/** Select the effective vault path using setting > FLEET_IDE_VAULT > default precedence. */
export function resolveVaultPath(
  savedVaultPath?: string | null,
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): VaultPathSelection {
  const saved = typeof savedVaultPath === "string" ? savedVaultPath.trim() : "";
  if (saved) return { path: expandConfiguredPath(saved), source: "setting" };
  const fromEnv = (env.FLEET_IDE_VAULT || "").trim();
  if (fromEnv) return { path: expandConfiguredPath(fromEnv), source: "env" };
  return { path: defaultVaultPath(home), source: "default" };
}

export function vaultSettings(savedVaultPath?: string | null): VaultSettings {
  const selection = resolveVaultPath(savedVaultPath);
  return { vaultPath: selection.path, defaultVaultPath: defaultVaultPath(), source: selection.source };
}

/**
 * Validate a configured vault path using the existing secret-root and private-file rules.
 * A missing default path is allowed (the vault is optional); every other missing, unsafe or
 * unreadable path fails with a visible 400 error. Returns the resolved real directory.
 */
export function validateConfiguredVaultPath(
  raw: string,
  origin = "Vault path",
  home: string = os.homedir(),
): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) throw vaultError(origin + " is required");
  const expanded = expandHome(trimmed);
  if (!path.isAbsolute(expanded)) throw vaultError(origin + " must be an absolute path or start with ~/: " + trimmed);
  const abs = path.resolve(expanded);
  if (isSecretWorkspaceRoot(abs)) throw vaultError("Secret folders cannot be used as the vault path: " + abs);
  const isDefault = abs === path.resolve(defaultVaultPath(home));
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" && isDefault) return abs;
    if (code === "ENOENT") throw vaultError(origin + " does not exist: " + abs);
    throw vaultError("Cannot read " + origin.toLowerCase() + ": " + abs);
  }
  if (!st.isDirectory()) throw vaultError(origin + " is not a folder: " + abs);
  try {
    fs.accessSync(abs, fs.constants.R_OK | fs.constants.X_OK);
  } catch {
    throw vaultError(origin + " is not readable: " + abs);
  }
  let real: string;
  try {
    real = fs.realpathSync(abs);
  } catch {
    throw vaultError(origin + " is not readable: " + abs);
  }
  if (isSecretWorkspaceRoot(real)) throw vaultError("Secret folders cannot be used as the vault path: " + real);
  return real;
}

/** The vault of this run, checked. Null when it is the default one and there is none. */
export function vaultFolder(saved: string | null | undefined, env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string | null {
  const { path: chosen, source } = resolveVaultPath(saved, env, home);
  const folder = validateConfiguredVaultPath(chosen, source === "env" ? "FLEET_IDE_VAULT" : source === "setting" ? "Vault setting" : "Vault path", home);
  return fs.existsSync(folder) ? folder : null;
}
