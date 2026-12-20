import test from "node:test";
import assert from "node:assert/strict";
import {
  backupStamp,
  parseBackupStamp,
  formatBackupDate,
} from "../shared/src/lib/backup-reminder.js";
const now = new Date("2026-12-20T12:00:00.000Z");
test("a saved backup stamp round-trips to its date", () => {
  const date = parseBackupStamp(backupStamp(now), now);
  assert.equal(date.getTime(), now.getTime());
  assert.equal(formatBackupDate(date, "en-GB"), "20 Dec 2026");
});
test("missing, malformed and future stamps give no reassurance", () => {
  for (const value of [
    null,
    undefined,
    "",
    "yesterday",
    1797768000000,
    "2026-12-20",
    "2026-13-45T00:00:00.000Z",
    "2027-06-01T00:00:00.000Z",
  ])
    assert.equal(parseBackupStamp(value, now), null);
});
