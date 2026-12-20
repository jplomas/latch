// What this installation knows about whole-vault backup files. It is a reminder, not
// proof: "saved" means a file was handed to the device, "verified" means a file was read
// back, decrypted and found to contain every current wallet.
export const BACKUP_KEY = "latch-vault-backup";
export const STALE_AFTER_DAYS = 183;
const DAY = 86400000;
function stamp(value, now) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value))
    return null;
  const date = new Date(value);
  // A date in the future (beyond clock drift) cannot be trusted as reassurance.
  if (Number.isNaN(date.getTime()) || date - now > DAY) return null;
  return date;
}
// Stored values: {saved, verified?} after a backup, or {reset: reason} when an event
// made every earlier backup insufficient.
export function backupSaved(now = new Date()) {
  return JSON.stringify({ saved: now.toISOString() });
}
export function backupVerified(previous, now = new Date()) {
  const state = backupState(previous, now);
  return JSON.stringify({
    saved: (state.saved || now).toISOString(),
    verified: now.toISOString(),
  });
}
export function backupReset(reason) {
  return JSON.stringify({ reset: reason === "passphrase" ? reason : "wallet" });
}
export function backupState(value, now = new Date()) {
  let data = null;
  try {
    data = typeof value === "string" ? JSON.parse(value) : null;
  } catch {
    // Earlier builds stored only the date a file was saved.
    if (stamp(value, now)) data = { saved: value };
  }
  const none = (status) => ({ status, saved: null, verified: null });
  if (!data || typeof data !== "object") return none("none");
  if (data.reset === "passphrase") return none("passphrase");
  if (data.reset === "wallet") return none("wallet");
  const saved = stamp(data.saved, now);
  if (!saved) return none("none");
  const verified = stamp(data.verified, now);
  const latest = verified && verified > saved ? verified : saved;
  return {
    status:
      now - latest > STALE_AFTER_DAYS * DAY
        ? "stale"
        : verified
          ? "verified"
          : "saved",
    saved,
    verified,
  };
}
export function formatBackupDate(date, locale) {
  return date.toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
// The line shown on the wallet list. "due" asks for attention; "urgent" means the vault
// has neither a current backup nor protected storage.
export function backupReminder(state, storageProtected, locale) {
  const on = (date) => formatBackupDate(date, locale);
  const current = state.status === "saved" || state.status === "verified";
  const text = {
    none: "No vault backup saved from this installation yet",
    wallet: "Vault not backed up since your last wallet was added",
    passphrase:
      "Vault not backed up since its passphrase changed. Older backups need the old passphrase",
    stale: state.saved
      ? `Vault backup is over six months old (${on(state.verified || state.saved)})`
      : "",
    saved: state.saved
      ? `Vault backed up ${on(state.saved)}, not yet verified`
      : "",
    verified: state.verified
      ? `Vault backup verified ${on(state.verified)}`
      : "",
  }[state.status];
  return {
    due: !current || !storageProtected,
    urgent: !current && !storageProtected,
    text: storageProtected
      ? text
      : `${text}. Browser storage is not protected and may be evicted`,
    action:
      state.status === "saved"
        ? "Verify backup"
        : current
          ? "Back up again"
          : "Back up all wallets",
  };
}
