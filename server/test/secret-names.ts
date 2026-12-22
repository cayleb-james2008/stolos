// Names the box has to hide or show. Every file made from this list is a fake in a temp folder.
export const ENV_NAMES = [".env", ".env.local", ".env.production"];
export const KEY_NAMES = ["server.pem", "tls.key", "id_ed25519", ".netrc", ".npmrc", "credentials.json", "service-account.json", "site-key.txt", "My Token.txt"];
export const OPEN_NAMES = [".env.example", "id_ed25519.pub"];
// Folders whose name says they hold keys, and names that only look a bit like it.
export const KEY_FOLDERS = ["secrets", "kalshi-keys", "wallet_backup", ".gnupg", "Restricted Material", "api.credentials"];
export const NEAR_FOLDERS = ["keyboard", "monkey", "design-tokens"];
// Hidden wherever they are.
export const CONTAINER_NAMES = ["site.p12", "site.pfx", "vault.kdbx", "release.keystore", "release.jks", "host.ppk", "cookies.sqlite", "cookies.txt", "cookies.json"];
// Hidden outside the project only.
export const WORDED_NAMES = ["wallet.txt", "seed-password.md", "api-keys.html", "mnemonic.json", "recovery_keys"];
export const NEAR_NAMES = ["hotkeys.ts", "tokens.css", "design-tokens.json", "secret_store.rs", "keyboard.md", "monkey.txt", "tokens.txt", "keynote.txt",
  "secret_boss.png", "key.svg", "secret.ogg", "secret.mp4", "password.woff2"];
export const LOGIN_FOLDERS = [".ssh", ".gnupg", ".aws", ".config/gh", ".docker", ".kube", ".claude", ".config/manicode", ".local/share/keyrings", ".local/share/opencode"];
// Data files with saved logins in them: never served to the preview.
export const DATA_NAMES = ["auth.json", "secrets.yaml", "api-tokens.txt"];
