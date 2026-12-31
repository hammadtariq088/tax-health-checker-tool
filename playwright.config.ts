import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
const real = process.env.LOCAL_SUPABASE_TEST === "1";
if (real && process.env.SUPABASE_URL !== "http://127.0.0.1:54321") {
  throw Error(
    "LOCAL_SUPABASE_TEST requires credentials for the disposable local stack at http://127.0.0.1:54321.",
  );
}
export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  timeout: 60000,
  expect: {timeout: 15000},
  use: {
    baseURL: "http://127.0.0.1:3199",
    launchOptions: {
      executablePath: existsSync("/usr/bin/google-chrome")
        ? "/usr/bin/google-chrome"
        : undefined,
    },
  },
  webServer: {
    command: "npm run dev -- -p 3199",
    url: "http://127.0.0.1:3199",
    timeout: 120000,
    env: {
      TSH_E2E: "1",
      PROCESSING_MODE:
        process.env.TSH_TEST_DRAFTS === "1" ? "disabled" : "synthetic",
      PUBLIC_ORGANISATION_ID: "",
      CONFIRMED_WHATSAPP_NUMBER: "",
      OPENAI_API_KEY: "",
      ALLOW_PAID_CALLS: "false",
      NEXT_TELEMETRY_DISABLED: "1",
      SUPABASE_URL: real ? "http://127.0.0.1:54321" : "http://127.0.0.1:3198",
      ...(!real
        ? {
            SUPABASE_PUBLISHABLE_KEY: "mock",
            SUPABASE_SECRET_KEY: "mock-secret",
          }
        : {}),
    },
  },
});
