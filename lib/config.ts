export function supabaseConfig() {
  const {
    SUPABASE_URL: rawUrl,
    SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SECRET_KEY: secret,
  } = process.env;
  const url = rawUrl?.trim().replace(/\/$/, "");
  if (
    !url ||
    (!/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(url) &&
      !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) ||
    !key?.trim() ||
    !secret?.trim() ||
    key === secret
  )
    return null;
  return { url, key, secret };
}
export function processingMode() {
  const env = process.env;
  if (env.PROCESSING_MODE === "synthetic" && env.NODE_ENV !== "production")
    return "synthetic";
  if (
    env.PROCESSING_MODE === "approved" &&
    env.NODE_ENV !== "test" &&
    env.CLIENT_GUIDANCE_APPROVED === "true" &&
    env.RULES_VALIDATED === "true" &&
    env.DATA_PROCESSING_APPROVED === "true" &&
    env.ALLOW_PAID_CALLS === "true" &&
    env.OPENAI_API_KEY
  )
    return "approved";
  return "disabled";
}
export function retentionHours() {
  const value = Number(process.env.REPORT_RETENTION_HOURS);
  return Number.isInteger(value) && value >= 1 && value <= 168 ? value : 24;
}
