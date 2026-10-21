import type { LandLocationValues } from "@/lib/lands/location-values";
import type { LandRegisteredHolderInput } from "@/lib/actions/lands";

export type MulkiyaExtractedHolder = {
  name: string;
  ownershipPct: string;
};

export type MulkiyaRawExtraction = {
  landName: string;
  governorate: string;
  wilayat: string;
  village: string;
  plotNumber: string;
  krookiNumber: string;
  mulkiaNumber: string;
  landUse: string;
  areaSqm: string;
  coordinates: string;
  certificateDate: string;
  holders: MulkiyaExtractedHolder[];
  extraNotes: string;
};

export type MulkiyaLandFormValues = {
  name: string;
  locationValues: LandLocationValues;
  plotNumber: string;
  landUse: string;
  areaSqm: string;
  coordinates: string;
  ownershipPct: string;
  acquisitionDate: string;
  notes: string;
  holders: LandRegisteredHolderInput[];
};
