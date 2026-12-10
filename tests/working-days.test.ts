import test from "node:test";
import assert from "node:assert/strict";
import {
  addWorkingDays,
  describeRepeat,
  easterSunday,
  firstSendAt,
  isWorkingDay,
  nextReminderDate,
  nextSendAt,
  SEND_TIME,
  sendTimeOn,
  publicHolidays,
  resumeSendAt,
  saDateOf,
} from "../supabase/functions/_shared/working-days";

test("Easter and South African public holidays", () => {
  assert.equal(easterSunday(2026), "2026-04-05");
  assert.equal(easterSunday(2027), "2027-03-28");
  assert.equal(easterSunday(2025), "2025-04-20");
  const h2026 = publicHolidays(2026);
  assert.ok(h2026.has("2026-04-03")); // Good Friday
  assert.ok(h2026.has("2026-04-06")); // Family Day
  assert.ok(h2026.has("2026-12-16"));
  // 2027: Human Rights Day falls on a Sunday → Monday 22 March too.
  assert.ok(publicHolidays(2027).has("2027-03-22"));
  // 2026: Freedom Day (27 April) is a Monday: no extra day.
  assert.ok(!h2026.has("2026-04-28"));
});

test("working days skip weekends and public holidays", () => {
  assert.equal(isWorkingDay("2026-11-20"), true); // Friday
  assert.equal(isWorkingDay("2026-11-21"), false); // Saturday
  assert.equal(isWorkingDay("2026-12-16"), false); // Day of Reconciliation
  // Friday + 3 working days → Wednesday.
  assert.equal(addWorkingDays("2026-11-20", 3), "2026-11-25");
  // Over Christmas: 24 Dec (Thu) + 1 → 25 holiday, 26 Sat, 27 Sun → 28 Dec.
  assert.equal(addWorkingDays("2026-12-24", 1), "2026-12-28");
  // Over Easter 2026: Thursday 2 April + 1 → Good Friday, weekend, Family Day → 7 April.
  assert.equal(addWorkingDays("2026-04-02", 1), "2026-04-07");
});

test("the next reminder in a series", () => {
  assert.equal(
    nextReminderDate("2026-11-20", "2026-11-20", "days", 7),
    "2026-11-27",
  );
  assert.equal(
    nextReminderDate("2026-11-20", "2026-11-20", "working_days", 3),
    "2026-11-25",
  );
  // Sent late (missed days): continues from today, never in the past.
  assert.equal(
    nextReminderDate("2026-11-01", "2026-11-20", "days", 7),
    "2026-11-27",
  );
  // Sent early with "Send now": continues from its planned date.
  assert.equal(
    nextReminderDate("2026-12-01", "2026-11-20", "days", 7),
    "2026-12-08",
  );
  // Stops after the end date, and for one-off reminders.
  assert.equal(
    nextReminderDate("2026-11-20", "2026-11-20", "days", 7, "2026-11-26"),
    null,
  );
  assert.equal(nextReminderDate("2026-11-20", "2026-11-20", "none", 7), null);
  assert.equal(
    describeRepeat("working_days", 3),
    "Repeats every 3 working days until paid",
  );
  assert.equal(
    describeRepeat("days", 7, "2027-01-31"),
    "Repeats every 7 days until 2027-01-31",
  );
  assert.equal(describeRepeat("none"), "");
});
test("send times: 08:00 South African time, never in the past; resume skips missed ones", () => {
  // 08:00 SAST is 06:00 UTC.
  assert.equal(SEND_TIME, "08:00");
  assert.equal(sendTimeOn("2026-12-07"), "2026-12-07T06:00:00.000Z");
  assert.equal(saDateOf("2026-12-07T22:30:00.000Z"), "2026-12-08");
  // Starting today after 08:00: goes at the next run (now).
  const later = "2026-12-07T08:30:00.000Z";
  assert.equal(firstSendAt("2026-12-07", "none", later), later);
  assert.equal(
    firstSendAt("2026-12-14", "working_days", later),
    "2026-12-14T06:00:00.000Z",
  );
  // "Every 5 minutes" (testing) starts straight away on the start date.
  assert.equal(firstSendAt("2026-12-07", "minutes", later), later);
  assert.equal(
    firstSendAt("2026-12-09", "minutes", later),
    "2026-12-08T22:00:00.000Z",
  );
  // Next in a series; none for one-offs.
  assert.equal(
    nextSendAt(
      {
        sendAt: "2026-12-11T06:00:00.000Z",
        repeatKind: "working_days",
        repeatEvery: 3,
      },
      "2026-12-11T06:01:00.000Z",
    ),
    // Fri 11 Dec + 3 working days, skipping 16 Dec (a public holiday).
    "2026-12-17T06:00:00.000Z",
  );
  assert.equal(nextSendAt({ sendAt: later, repeatKind: "none" }, later), null);
  assert.equal(
    nextSendAt({ sendAt: later, repeatKind: "minutes", repeatEvery: 5 }, later),
    "2026-12-07T08:35:00.000Z",
  );
  // Resuming: unchanged if still ahead; otherwise the next 08:00 on a working day.
  const ahead = {
    sendAt: "2026-12-09T06:00:00.000Z",
    repeatKind: "none" as const,
  };
  assert.equal(resumeSendAt(ahead, later), ahead.sendAt);
  const missed = {
    sendAt: "2026-12-04T06:00:00.000Z",
    repeatKind: "working_days" as const,
    repeatEvery: 3,
  };
  // Monday 7 Dec at 07:00 SAST: today at 08:00; at 10:30 SAST: Tuesday.
  assert.equal(
    resumeSendAt(missed, "2026-12-07T05:00:00.000Z"),
    "2026-12-07T06:00:00.000Z",
  );
  assert.equal(resumeSendAt(missed, later), "2026-12-08T06:00:00.000Z");
  assert.equal(
    resumeSendAt({ ...missed, repeatKind: "minutes", repeatEvery: 5 }, later),
    "2026-12-07T08:35:00.000Z",
  );
  assert.equal(
    describeRepeat("minutes", 5),
    "Repeats every 5 minutes (testing) until paid",
  );
});
