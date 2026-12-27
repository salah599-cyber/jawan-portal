import type { FamilyKycStatus } from "@/lib/generated/prisma/client";
import type { FamilyMemberDocumentType, FamilyMemberIdType } from "@/lib/generated/prisma/client";

/** Non-passport family IDs use a 30-day reminder window before expiry. */
export const DEFAULT_FAMILY_ID_REMINDER_DAYS = 30;

/** Passport renewal reminders start this many months before the expiry date. */
export const PASSPORT_REMINDER_MONTHS_BEFORE_EXPIRY = 6;

export function isPassportIdType(idType: FamilyMemberIdType | string | null | undefined): boolean {
  return idType === "PASSPORT";
}

export function isPassportDocumentType(
  documentType: FamilyMemberDocumentType | string | null | undefined,
): boolean {
  return documentType === "PASSPORT";
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

export function passportReminderDate(expiryDate: Date): Date {
  return startOfDay(addMonths(expiryDate, -PASSPORT_REMINDER_MONTHS_BEFORE_EXPIRY));
}

export function isInFamilyExpiryReminderWindow(
  expiryDate: Date | null | undefined,
  options: {
    idType?: FamilyMemberIdType | string | null;
    documentType?: FamilyMemberDocumentType | string | null;
    now?: Date;
  } = {},
): boolean {
  if (!expiryDate) return false;
  const now = startOfDay(options.now ?? new Date());
  if (startOfDay(expiryDate) < now) return true;

  const isPassport =
    isPassportIdType(options.idType) || isPassportDocumentType(options.documentType);
  if (isPassport) {
    return now >= passportReminderDate(expiryDate);
  }

  const limit = new Date(now);
  limit.setDate(limit.getDate() + DEFAULT_FAMILY_ID_REMINDER_DAYS);
  const expiry = startOfDay(expiryDate);
  return expiry >= now && expiry <= limit;
}

export function familyExpiryReminderCalendarDate(
  expiryDate: Date,
  options: { idType?: FamilyMemberIdType | string | null; documentType?: FamilyMemberDocumentType | string | null } = {},
): Date {
  const isPassport =
    isPassportIdType(options.idType) || isPassportDocumentType(options.documentType);
  if (isPassport) {
    return passportReminderDate(expiryDate);
  }
  return expiryDate;
}

/** Latest expiry date to load when searching for family reminder candidates. */
export function familyExpiryReminderQueryHorizon(now = new Date()): Date {
  return addMonths(startOfDay(now), PASSPORT_REMINDER_MONTHS_BEFORE_EXPIRY + 1);
}

export function familyExpiryVisualState(
  expiryDate: string | Date | null | undefined,
  options: {
    idType?: FamilyMemberIdType | string | null;
    documentType?: FamilyMemberDocumentType | string | null;
  } = {},
): "expired" | "expiring" | null {
  if (!expiryDate) return null;
  const date = typeof expiryDate === "string" ? new Date(expiryDate) : expiryDate;
  if (Number.isNaN(date.getTime())) return null;
  if (isExpired(date)) return "expired";
  if (isInFamilyExpiryReminderWindow(date, options)) return "expiring";
  return null;
}

export function parseDecimal(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const num = parseFloat(value);
  return Number.isNaN(num) ? null : num;
}

export function parseDate(value: string | null | undefined): Date | null {
  if (!value?.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isExpiringWithinDays(expiryDate: Date | null | undefined, days: number): boolean {
  if (!expiryDate) return false;
  const now = startOfDay(new Date());
  const limit = new Date(now);
  limit.setDate(limit.getDate() + days);
  const expiry = startOfDay(expiryDate);
  return expiry >= now && expiry <= limit;
}

export function isExpired(expiryDate: Date | null | undefined): boolean {
  if (!expiryDate) return false;
  return startOfDay(expiryDate) < startOfDay(new Date());
}

export function resolveKycStatus(
  storedStatus: FamilyKycStatus | string,
  idExpiryDate: Date | null | undefined,
): FamilyKycStatus | "EXPIRED" {
  if (idExpiryDate && isExpired(idExpiryDate)) return "EXPIRED";
  return storedStatus as FamilyKycStatus;
}

export function getStakeTargetLabel(stake: {
  entity?: { name: string } | null;
  asset?: { name: string } | null;
  landParcel?: { name: string } | null;
  registeredCompany?: { name: string } | null;
  reProperty?: { name: string } | null;
  vehicle?: { name: string } | null;
}): string {
  if (stake.asset) return stake.asset.name;
  if (stake.landParcel) return stake.landParcel.name;
  if (stake.registeredCompany) return stake.registeredCompany.name;
  if (stake.reProperty) return stake.reProperty.name;
  if (stake.vehicle) return stake.vehicle.name;
  if (stake.entity) return stake.entity.name;
  return "—";
}

export function getDesignationTargetLabel(designation: {
  insurancePolicy?: { policyNumber: string; insurer: string } | null;
  asset?: { name: string } | null;
  landParcel?: { name: string } | null;
  registeredCompany?: { name: string } | null;
  reProperty?: { name: string } | null;
  vehicle?: { name: string } | null;
}): string {
  if (designation.insurancePolicy) {
    return `${designation.insurancePolicy.insurer} — ${designation.insurancePolicy.policyNumber}`;
  }
  if (designation.asset) return designation.asset.name;
  if (designation.landParcel) return designation.landParcel.name;
  if (designation.registeredCompany) return designation.registeredCompany.name;
  if (designation.reProperty) return designation.reProperty.name;
  if (designation.vehicle) return designation.vehicle.name;
  return "—";
}
