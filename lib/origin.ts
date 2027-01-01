export function isAllowedOrigin(
  headers: Headers,
  environment: NodeJS.ProcessEnv["NODE_ENV"],
  appOrigin: string | undefined,
) {
  const origin = headers.get("origin");
  if (!origin) return false;

  // Require a single serialized origin, without credentials, paths or query strings.
  const url = URL.parse(origin);
  if (
    !url ||
    url.origin !== origin ||
    url.host !== headers.get("host")?.toLowerCase()
  )
    return false;

  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (environment === "development" || environment === "test")
    return local && (url.protocol === "http:" || url.protocol === "https:");

  // A matching Host alone would also trust every deployment alias.
  return (
    !local &&
    url.protocol === "https:" &&
    !url.hostname.includes("*") &&
    origin === appOrigin?.trim().replace(/\/$/, "")
  );
}
