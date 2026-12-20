// When the whole vault was last saved as a backup file on this installation.
// Cleared whenever a wallet is added, so a recorded date always covers every wallet.
export const BACKUP_KEY = "latch-vault-backup";
export function backupStamp(now = new Date()) {
  return now.toISOString();
}
export function parseBackupStamp(value, now = new Date()) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value))
    return null;
  const date = new Date(value);
  // A date in the future (beyond clock drift) cannot be trusted as reassurance.
  if (Number.isNaN(date.getTime()) || date - now > 86400000) return null;
  return date;
}
export function formatBackupDate(date, locale) {
  return date.toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
