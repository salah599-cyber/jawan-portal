import { OMAN_GOVERNORATES, getWilayatsForGovernorate } from "@/lib/data/oman-locations";
import { LAND_COUNTRY_OPTIONS } from "@/lib/data/countries";

export type LandLocationValues = {
  locationType: "OMAN" | "INTERNATIONAL";
  governorate: string;
  wilayat: string;
  country: string;
  countryOther: string;
  region: string;
  city: string;
  village: string;
  krookiNumber: string;
  mulkiaNumber: string;
};

export function initialLandLocationValues(land?: {
  locationType?: string | null;
  country?: string | null;
  governorate?: string | null;
  wilayat?: string | null;
  region?: string | null;
  city?: string | null;
  village?: string | null;
  krookiNumber?: string | null;
  mulkiaNumber?: string | null;
}): LandLocationValues {
  const locationType = land?.locationType === "INTERNATIONAL" ? "INTERNATIONAL" : "OMAN";
  const country = land?.country ?? "Oman";
  const isKnownCountry = LAND_COUNTRY_OPTIONS.includes(country as (typeof LAND_COUNTRY_OPTIONS)[number]);

  return {
    locationType,
    governorate: land?.governorate ?? OMAN_GOVERNORATES[0],
    wilayat: land?.wilayat ?? getWilayatsForGovernorate(land?.governorate ?? OMAN_GOVERNORATES[0])[0] ?? "",
    country: locationType === "INTERNATIONAL" ? country : "Oman",
    countryOther: locationType === "INTERNATIONAL" && !isKnownCountry ? country : "",
    region: land?.region ?? "",
    city: land?.city ?? "",
    village: land?.village ?? "",
    krookiNumber: land?.krookiNumber ?? "",
    mulkiaNumber: land?.mulkiaNumber ?? "",
  };
}
