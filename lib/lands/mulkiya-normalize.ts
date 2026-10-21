import { OMAN_GOVERNORATES, OMAN_WILAYATS, getWilayatsForGovernorate } from "@/lib/data/oman-locations";
import { LAND_USE_LABELS } from "@/lib/labels";
import { initialLandLocationValues } from "@/lib/lands/location-values";
import type { LandRegisteredHolderInput } from "@/lib/actions/lands";
import type { MulkiyaLandFormValues, MulkiyaRawExtraction } from "@/lib/lands/mulkiya-types";

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const LAND_USE_KEYS = Object.keys(LAND_USE_LABELS);

const ARABIC_LAND_USE: Record<string, string> = {
  سكني: "RESIDENTIAL",
  سكنية: "RESIDENTIAL",
  تجاري: "COMMERCIAL",
  تجارية: "COMMERCIAL",
  زراعي: "AGRICULTURAL",
  زراعية: "AGRICULTURAL",
  صناعي: "INDUSTRIAL",
  صناعية: "INDUSTRIAL",
  مختلط: "MIXED",
};

export function normalizeArabicDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (char) => String(ARABIC_INDIC_DIGITS.indexOf(char)));
}

function trimOrEmpty(value: string | undefined | null): string {
  return String(value ?? "").trim();
}

function findGovernorateForWilayat(wilayat: string): string | undefined {
  const target = wilayat.trim().toLowerCase();
  if (!target) return undefined;
  for (const [governorate, wilayats] of Object.entries(OMAN_WILAYATS)) {
    if (wilayats.some((w) => w.toLowerCase() === target)) return governorate;
  }
  return undefined;
}

function matchWilayatInGovernorate(governorate: string, wilayat: string): string | undefined {
  const wilayats = getWilayatsForGovernorate(governorate);
  const target = wilayat.trim().toLowerCase();
  if (!target) return undefined;
  return wilayats.find((w) => w.toLowerCase() === target);
}

export function snapOmanLocation(
  governorate: string,
  wilayat: string,
): { governorate: string; wilayat: string } {
  const govInput = trimOrEmpty(governorate);
  const wilInput = trimOrEmpty(wilayat);

  if (wilInput) {
    const govFromWil = findGovernorateForWilayat(wilInput);
    if (govFromWil) {
      const matchedWil =
        matchWilayatInGovernorate(govFromWil, wilInput) ??
        OMAN_WILAYATS[govFromWil as keyof typeof OMAN_WILAYATS]?.find(
          (w) => w.toLowerCase() === wilInput.toLowerCase(),
        ) ??
        wilInput;
      return { governorate: govFromWil, wilayat: matchedWil };
    }
  }

  const isKnownGov = (OMAN_GOVERNORATES as readonly string[]).includes(govInput);
  if (isKnownGov) {
    const matched = wilInput ? matchWilayatInGovernorate(govInput, wilInput) : undefined;
    if (matched) return { governorate: govInput, wilayat: matched };
    const fallbackWil = getWilayatsForGovernorate(govInput)[0] ?? "";
    return { governorate: govInput, wilayat: wilInput || fallbackWil };
  }

  const defaultGov = OMAN_GOVERNORATES[0];
  return {
    governorate: defaultGov,
    wilayat: getWilayatsForGovernorate(defaultGov)[0] ?? "",
  };
}

export function mapLandUse(raw: string): string {
  const normalized = trimOrEmpty(raw);
  if (!normalized) return "RESIDENTIAL";
  const upper = normalized.toUpperCase();
  if (LAND_USE_KEYS.includes(upper)) return upper;
  const arabicKey = Object.keys(ARABIC_LAND_USE).find((key) => normalized.includes(key));
  if (arabicKey) return ARABIC_LAND_USE[arabicKey];
  return "OTHER";
}

function parseAreaSqm(raw: string): string {
  const digits = normalizeArabicDigits(trimOrEmpty(raw)).replace(/[^\d.,]/g, "").replace(",", ".");
  if (!digits) return "";
  const value = Number.parseFloat(digits);
  if (Number.isNaN(value) || value <= 0) return "";
  return String(value);
}

function parseCertificateDate(raw: string): string {
  const value = trimOrEmpty(raw);
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const dmy = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const [, day, month, year] = dmy;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return "";
}

function suggestLandName(
  landName: string,
  village: string,
  wilayat: string,
  plotNumber: string,
): string {
  const explicit = trimOrEmpty(landName);
  if (explicit) return explicit;
  const areaLabel = trimOrEmpty(village) || trimOrEmpty(wilayat);
  const plot = trimOrEmpty(plotNumber);
  if (areaLabel && plot) return `${areaLabel} Plot ${plot}`;
  if (areaLabel) return areaLabel;
  if (plot) return `Plot ${plot}`;
  return "";
}

function normalizeHolders(holders: MulkiyaRawExtraction["holders"]): LandRegisteredHolderInput[] {
  const rows = holders
    .map((holder) => ({
      name: trimOrEmpty(holder.name),
      ownershipPct: normalizeArabicDigits(trimOrEmpty(holder.ownershipPct)),
      email: "",
      phone: "",
      notes: "",
    }))
    .filter((holder) => holder.name.length > 0);
  return rows.length > 0 ? rows : [{ name: "", ownershipPct: "", email: "", phone: "", notes: "" }];
}

function resolveOwnershipPct(holders: LandRegisteredHolderInput[]): string {
  const named = holders.filter((holder) => holder.name.trim().length > 0);
  if (named.length === 1 && named[0].ownershipPct) {
    const pct = Number.parseFloat(normalizeArabicDigits(named[0].ownershipPct));
    if (!Number.isNaN(pct) && pct > 0 && pct <= 100) return String(pct);
  }
  return "100";
}

export function normalizeMulkiyaExtraction(raw: MulkiyaRawExtraction): MulkiyaLandFormValues {
  const village = trimOrEmpty(raw.village);
  const plotNumber = normalizeArabicDigits(trimOrEmpty(raw.plotNumber));
  const krookiNumber = normalizeArabicDigits(trimOrEmpty(raw.krookiNumber));
  const mulkiaNumber = normalizeArabicDigits(trimOrEmpty(raw.mulkiaNumber));
  const { governorate, wilayat } = snapOmanLocation(raw.governorate, raw.wilayat);

  const locationValues = initialLandLocationValues({
    locationType: "OMAN",
    country: "Oman",
    governorate,
    wilayat,
    village,
  });
  locationValues.krookiNumber = krookiNumber;
  locationValues.mulkiaNumber = mulkiaNumber;

  const holders = normalizeHolders(raw.holders);
  const extraNotes = trimOrEmpty(raw.extraNotes);
  const notes = extraNotes ? extraNotes : "";

  return {
    name: suggestLandName(raw.landName, village, wilayat, plotNumber),
    locationValues,
    plotNumber,
    landUse: mapLandUse(raw.landUse),
    areaSqm: parseAreaSqm(raw.areaSqm),
    coordinates: trimOrEmpty(raw.coordinates),
    ownershipPct: resolveOwnershipPct(holders),
    acquisitionDate: parseCertificateDate(raw.certificateDate),
    notes,
    holders,
  };
}
