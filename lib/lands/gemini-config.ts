export function getGeminiApiKey(): string | null {
  return (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ??
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    null
  );
}

export function getMulkiyaGeminiModel(): string {
  return process.env.MULKIA_GEMINI_MODEL ?? "gemini-3.8-flash";
}
