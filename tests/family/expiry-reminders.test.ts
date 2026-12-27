import { describe, expect, it } from "vitest";
import {
  DEFAULT_FAMILY_ID_REMINDER_DAYS,
  familyExpiryReminderCalendarDate,
  isInFamilyExpiryReminderWindow,
  passportReminderDate,
} from "@/lib/family/helpers";

describe("family expiry reminders", () => {
  it("opens passport reminders six months before expiry", () => {
    const expiry = new Date(2026, 11, 31);
    const reminderOn = passportReminderDate(expiry);
    expect(reminderOn.getFullYear()).toBe(2026);
    expect(reminderOn.getMonth()).toBe(5);
    expect(reminderOn.getDate()).toBe(30);

    expect(
      isInFamilyExpiryReminderWindow(expiry, {
        idType: "PASSPORT",
        now: new Date(2026, 5, 29),
      }),
    ).toBe(false);

    expect(
      isInFamilyExpiryReminderWindow(expiry, {
        idType: "PASSPORT",
        now: new Date(2026, 5, 30),
      }),
    ).toBe(true);
  });

  it("uses expiry date as calendar date for non-passport IDs within the default window", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    const expiry = new Date("2026-01-20T12:00:00Z");

    expect(isInFamilyExpiryReminderWindow(expiry, { idType: "OMANI_ID", now })).toBe(true);
    expect(familyExpiryReminderCalendarDate(expiry, { idType: "OMANI_ID" })).toEqual(expiry);

    const farExpiry = new Date(now);
    farExpiry.setDate(farExpiry.getDate() + DEFAULT_FAMILY_ID_REMINDER_DAYS + 5);
    expect(isInFamilyExpiryReminderWindow(farExpiry, { idType: "OMANI_ID", now })).toBe(false);
  });

  it("treats passport KYC documents like passport IDs", () => {
    const expiry = new Date("2026-08-15T12:00:00Z");
    const now = new Date("2026-02-15T12:00:00Z");
    expect(isInFamilyExpiryReminderWindow(expiry, { documentType: "PASSPORT", now })).toBe(true);
    const calendarDate = familyExpiryReminderCalendarDate(expiry, { documentType: "PASSPORT" });
    expect(calendarDate.getFullYear()).toBe(2026);
    expect(calendarDate.getMonth()).toBe(1);
    expect(calendarDate.getDate()).toBe(15);
  });
});