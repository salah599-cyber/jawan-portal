import { ChatGoogle } from "@langchain/google";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import { OMAN_GOVERNORATES, OMAN_WILAYATS } from "@/lib/data/oman-locations";
import { LAND_USE_LABELS } from "@/lib/labels";
import { assertValidUploadFile } from "@/lib/blob";
import { getGeminiApiKey, getMulkiyaGeminiModel } from "@/lib/lands/gemini-config";
import { normalizeMulkiyaExtraction } from "@/lib/lands/mulkiya-normalize";
import type { MulkiyaLandFormValues, MulkiyaRawExtraction } from "@/lib/lands/mulkiya-types";

const MULKIA_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MulkiyaHolderSchema = z.object({
  name: z.string().describe("Registered holder name exactly as printed on the mulkiya"),
  ownershipPct: z
    .string()
    .describe("Ownership share percentage as printed, or empty string if not shown"),
});

const MulkiyaExtractionSchema = z.object({
  landName: z.string().describe("Suggested land name in English, or empty"),
  governorate: z
    .string()
    .describe("Oman governorate in English matching the portal dropdown, or empty"),
  wilayat: z
    .string()
    .describe("Oman wilayat in English matching the portal dropdown, or empty"),
  village: z.string().describe("Village or area in Arabic as printed, or empty"),
  plotNumber: z.string().describe("Plot number, or empty"),
  krookiNumber: z.string().describe("Krooki number, or empty"),
  mulkiaNumber: z.string().describe("Mulkia / title deed number, or empty"),
  landUse: z
    .string()
    .describe(
      `Land use: one of ${Object.keys(LAND_USE_LABELS).join(", ")} or Arabic equivalent, or empty`,
    ),
  areaSqm: z.string().describe("Land area in square meters as printed, or empty"),
  coordinates: z.string().describe("GPS or coordinate text if present, or empty"),
  certificateDate: z
    .string()
    .describe("Issue or registration date as YYYY-MM-DD if possible, or empty"),
  holders: z.array(MulkiyaHolderSchema).describe("All registered owners on the deed"),
  extraNotes: z
    .string()
    .describe("Other useful facts: boundaries, civil IDs, block references, or empty"),
});

function mimeTypeForFile(file: File): string {
  if (file.type && MULKIA_MIME_TYPES.has(file.type)) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function assertMulkiyaMimeType(file: File): void {
  const mime = mimeTypeForFile(file);
  if (!MULKIA_MIME_TYPES.has(mime)) {
    throw new Error("Mulkiya import supports PDF, JPG, PNG, or WEBP files only.");
  }
}

function buildSystemPrompt(): string {
  const governorateList = OMAN_GOVERNORATES.join(", ");
  const wilayatJson = JSON.stringify(OMAN_WILAYATS);
  const landUseList = Object.entries(LAND_USE_LABELS)
    .map(([key, label]) => `${key} (${label})`)
    .join(", ");

  return `You extract structured land registration data from an Oman title deed (mulkiya / سند ملكية).
The document is in Arabic and may be a scan — read it carefully with OCR.

Rules:
- Output governorate and wilayat using EXACT English values from these lists:
  Governorates: ${governorateList}
  Wilayats by governorate: ${wilayatJson}
- Keep village and holder names in Arabic as printed.
- Use empty strings for missing fields (never null).
- Land use must be one of: ${landUseList}
- Convert dates to YYYY-MM-DD when possible.
- For Sur (سور), wilayat is typically "Sur" in Ash Sharqiyah South.`;
}

export async function extractMulkiyaLandFields(file: File): Promise<MulkiyaLandFormValues> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "Mulkiya import is not configured. Set GOOGLE_GENERATIVE_AI_API_KEY in the environment.",
    );
  }

  assertValidUploadFile(file);
  assertMulkiyaMimeType(file);

  const mimeType = mimeTypeForFile(file);
  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");

  const llm = new ChatGoogle({
    model: getMulkiyaGeminiModel(),
    apiKey,
    thinkingLevel: "low",
    maxOutputTokens: 8192,
  });

  const structured = llm.withStructuredOutput(MulkiyaExtractionSchema, { method: "jsonSchema" });

  const parsed = (await structured.invoke([
    new SystemMessage(buildSystemPrompt()),
    new HumanMessage({
      content: [
        {
          type: "file",
          source_type: "base64",
          mime_type: mimeType,
          data: base64,
        },
        {
          type: "text",
          text:
            "Extract all land registration fields from this mulkiya. Return only the structured JSON fields.",
        },
      ],
    }),
  ])) as MulkiyaRawExtraction;

  return normalizeMulkiyaExtraction(parsed);
}
