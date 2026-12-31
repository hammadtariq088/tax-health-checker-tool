import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { pdf } from "../pdf";

// Opt in only on a disposable local stack. Never resolve a remote endpoint.
test("local Supabase guidance lifecycle and review", async ({ page }) => {
  test.skip(process.env.LOCAL_SUPABASE_TEST !== "1");
  test.setTimeout(120000);
  const db = createClient(
    "http://127.0.0.1:54321",
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false } },
  );
  const org_id = crypto.randomUUID();
  const login = {
    email: org_id + "@example.test",
    password: crypto.randomUUID(),
  };
  const {
    data: { user },
    error,
  } = await db.auth.admin.createUser({ ...login, email_confirm: true });
  if (error || !user) throw Error("Failed to create synthetic admin");
  const headers = { Origin: "http://127.0.0.1:3199" };
  const admin = async (data: object) => {
    const res = await page.request.post("/api/admin", { headers, data });
    expect(res.ok()).toBeTruthy();
  };
  const file = {
    name: "synthetic.pdf",
    mimeType: "application/pdf",
    buffer: pdf(["Tax Year: 2099", "Widget > 1. Severity: Low"]),
  };
  const upload = async (replace = "") => {
    const res = await page.request.post("/api/admin", {
      headers,
      multipart: {
        file,
        replace,
      },
    });
    expect(res.ok()).toBeTruthy();
    const { data } = await db
      .from("versions")
      .select("id")
      .eq("org_id", org_id)
      .eq("status", "ready")
      .single()
      .throwOnError();
    return data.id;
  };
  try {
    await db
      .from("organisations")
      .insert({ id: org_id, name: "Synthetic browser test" })
      .throwOnError();
    await db
      .from("memberships")
      .insert({ user_id: user.id, org_id, role: "admin" })
      .throwOnError();
    expect(
      (await page.request.post("/api/session", { headers, data: login })).ok(),
    ).toBeTruthy();
    await page.goto("/admin/knowledge-base");
    await expect(page.getByText("No documents yet.")).toBeVisible();
    const id = await upload();
    await admin({ action: "approve", id });
    expect(
      (
        await page.request.post("/api/admin", { headers, multipart: { file } })
      ).status(),
    ).toBe(400);
    const scan = () =>
      page.request.post("/api/review", {
        headers,
        multipart: {
          file: { ...file, buffer: pdf(["Tax Year: 2099", "Widget: 2"]) },
          consent: "yes",
          synthetic: "yes",
        },
      });
    expect((await scan()).ok()).toBeTruthy();
    await page.goto("/results");
    await expect(page.getByRole("heading", { name: "Widget" })).toBeVisible();
    const next = await upload(id);
    expect((await (await scan()).json()).error).toBe(
      "No approved guidance available",
    );
    await admin({ action: "delete", id: next });
    await admin({ action: "delete", id });
  } finally {
    const { data } = await db
      .from("versions")
      .select("path")
      .eq("org_id", org_id);
    if (data?.length)
      await db.storage.from("guidance").remove(data.map((d) => d.path));
    await db.auth.admin.deleteUser(user.id);
    for (const table of [
      "guest_sessions",
      "guest_limits",
      "versions",
      "reviewer_decisions",
      "settings",
    ])
      await db.from(table).delete().eq("org_id", org_id);
    await db.from("organisations").delete().eq("id", org_id);
  }
});
