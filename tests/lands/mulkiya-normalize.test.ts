import { describe, expect, it } from "vitest";
import {
  mapLandUse,
  normalizeArabicDigits,
  normalizeMulkiyaExtraction,
  snapOmanLocation,
} from "@/lib/lands/mulkiya-normalize";

describe("normalizeArabicDigits", () => {
  it("converts Arabic-Indic numerals", () => {
    expect(normalizeArabicDigits("رقم ٣٣")).toBe("رقم 33");
  });
});

describe("snapOmanLocation", () => {
  it("maps Sur to Ash Sharqiyah South", () => {
    expect(snapOmanLocation("", "Sur")).toEqual({
      governorate: "Ash Sharqiyah South",
      wilayat: "Sur",
    });
  });

  it("corrects governorate when wilayat belongs elsewhere", () => {
    expect(snapOmanLocation("Muscat", "Sur")).toEqual({
      governorate: "Ash Sharqiyah South",
      wilayat: "Sur",
    });
  });
});

describe("mapLandUse", () => {
  it("maps Arabic residential label", () => {
    expect(mapLandUse("سكني")).toBe("RESIDENTIAL");
  });

  it("passes through known enum keys", () => {
    expect(mapLandUse("COMMERCIAL")).toBe("COMMERCIAL");
  });
});

describe("normalizeMulkiyaExtraction", () => {
  it("builds a suggested land name and holder share", () => {
    const result = normalizeMulkiyaExtraction({
      landName: "",
      governorate: "Ash Sharqiyah South",
      wilayat: "Sur",
      village: "سور الحديد",
      plotNumber: "٣٣",
      krookiNumber: "",
      mulkiaNumber: "12345",
      landUse: "سكني",
      areaSqm: "٦٠٠",
      coordinates: "",
      certificateDate: "15/01/2024",
      holders: [{ name: "محمد", ownershipPct: "١٠٠" }],
      extraNotes: "Boundary note",
    });

    expect(result.name).toBe("سور الحديد Plot 33");
    expect(result.plotNumber).toBe("33");
    expect(result.areaSqm).toBe("600");
    expect(result.landUse).toBe("RESIDENTIAL");
    expect(result.acquisitionDate).toBe("2024-01-15");
    expect(result.locationValues.governorate).toBe("Ash Sharqiyah South");
    expect(result.locationValues.wilayat).toBe("Sur");
    expect(result.locationValues.mulkiaNumber).toBe("12345");
    expect(result.ownershipPct).toBe("100");
    expect(result.holders[0]?.name).toBe("محمد");
    expect(result.notes).toBe("Boundary note");
  });
});
