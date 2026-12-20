import test from "node:test";
import assert from "node:assert/strict";
import {
  backupSaved,
  backupVerified,
  backupReset,
  backupState,
  backupReminder,
} from "../shared/src/lib/backup-reminder.js";
const now = new Date("2026-12-20T12:00:00.000Z");
const later = (days) => new Date(now.getTime() + days * 86400000);
test("saving then verifying a backup is recorded with both dates", () => {
  const saved = backupSaved(now);
  assert.equal(backupState(saved, now).status, "saved");
  const verified = backupVerified(saved, later(1));
  const state = backupState(verified, later(1));
  assert.equal(state.status, "verified");
  assert.equal(state.saved.getTime(), now.getTime());
  assert.equal(state.verified.getTime(), later(1).getTime());
  assert.equal(backupState(backupVerified(null, now), now).status, "verified");
});
test("a new wallet or passphrase change withdraws the reassurance", () => {
  assert.equal(backupState(backupReset("wallet"), now).status, "wallet");
  assert.equal(
    backupState(backupReset("passphrase"), now).status,
    "passphrase",
  );
  assert.equal(backupState(backupReset("anything"), now).status, "wallet");
});
test("backups go stale after six months unless verified since", () => {
  const saved = backupSaved(now);
  assert.equal(backupState(saved, later(183)).status, "saved");
  assert.equal(backupState(saved, later(184)).status, "stale");
  const verified = backupVerified(saved, later(100));
  assert.equal(backupState(verified, later(184)).status, "verified");
  assert.equal(backupState(verified, later(284)).status, "stale");
});
test("missing, malformed and future records give no reassurance", () => {
  for (const value of [
    null,
    undefined,
    "",
    "yesterday",
    1797768000000,
    "{}",
    "[]",
    '{"saved":"2026-12-20"}',
    '{"saved":"2026-13-45T00:00:00.000Z"}',
    '{"saved":"2027-06-01T00:00:00.000Z"}',
  ])
    assert.equal(backupState(value, now).status, "none");
  assert.equal(backupState("2026-12-01T00:00:00.000Z", now).status, "saved");
});
test("the reminder asks for attention unless backed up and protected", () => {
  const line = (value, protectedStorage, at = now) =>
    backupReminder(backupState(value, at), protectedStorage, "en-GB");
  const verified = line(backupVerified(backupSaved(now), now), true);
  assert.deepEqual(
    [verified.due, verified.urgent, verified.action],
    [false, false, "Back up again"],
  );
  assert.match(verified.text, /verified 20 Dec 2026$/);
  const saved = line(backupSaved(now), true);
  assert.deepEqual([saved.due, saved.action], [false, "Verify backup"]);
  const unprotected = line(backupSaved(now), false);
  assert.deepEqual([unprotected.due, unprotected.urgent], [true, false]);
  assert.match(unprotected.text, /not protected/);
  for (const value of [
    null,
    backupReset("wallet"),
    backupReset("passphrase"),
  ]) {
    assert.deepEqual(
      [
        line(value, true).due,
        line(value, true).urgent,
        line(value, false).urgent,
      ],
      [true, false, true],
    );
    assert.equal(line(value, true).action, "Back up all wallets");
  }
  const stale = line(backupSaved(now), true, later(200));
  assert.equal(stale.due, true);
  assert.match(stale.text, /over six months old \(20 Dec 2026\)/);
});
