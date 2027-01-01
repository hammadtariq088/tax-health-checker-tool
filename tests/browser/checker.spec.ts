import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { pdf } from "../pdf";

const real = process.env.LOCAL_SUPABASE_TEST === "1";
const id = "12345678-1234-4234-8234-123456789001";
const user = { id, email: "member@example.test", role: "authenticated" };
const token = [
  { alg: "HS256" },
  { sub: id, role: user.role, exp: Math.floor(Date.now() / 1000) + 3600 },
  "synthetic",
]
  .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
  .join(".");
let count = 0;
let run: Record<string, unknown> | undefined;
let enabled = false;
let role = "member";
const guests = new Map<string, string>();
let leads: Record<string, unknown>[] = [];
const docs: Record<string, unknown>[] = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, "http://127.0.0.1");
  const path = url.pathname.split("/").pop();
  if (
    url.pathname.startsWith("/storage/v1/object/guidance/") &&
    req.method === "POST"
  ) {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ Key: "mock" }));
    return;
  }
  let raw = "";
  for await (const data of req) raw += data;
  const body = raw ? JSON.parse(raw) : {};
  const send = (data: unknown) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  switch (path) {
    case "logout":
      return send({});
    case "token":
      if (body.password === "wrong") {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({ error: "invalid_grant", message: "Invalid login" }),
        );
      }
      return send({
        access_token: token,
        refresh_token: "fake",
        token_type: "bearer",
        expires_in: 3600,
        user,
      });
    case "user":
      return send(user);
    case "memberships":
      return send(role === "missing" ? [] : { org_id: id, role });
    case "chunks":
      return send(
        req.method === "POST" ? body.map((c: object) => ({ ...c, id })) : [],
      );
    case "organisations":
      return send(
        url.searchParams.get("select") === "id" ? [{ id }] : { scan_count: 1 },
      );
    case "guest_session":
      if (body.p_hours > 0 && !guests.has(body.p_hash))
        guests.set(body.p_hash, crypto.randomUUID());
      return send(guests.get(body.p_hash) ?? null);
    case "settings":
      return send({ min_score: 0.8 });
    case "submit_whatsapp_lead":
      if (body.p_report && (!run || run.guest_id !== body.p_guest))
        return send("denied");
      if (leads.some((l) => l.whatsapp_number === body.p_number))
        return send("duplicate");
      leads.push({
        id: crypto.randomUUID(),
        whatsapp_number: body.p_number,
        source: body.p_report ? "Synthetic" : "Sample",
        created_at: new Date().toISOString(),
        status: "New",
      });
      return send("accepted");
    case "whatsapp_leads": {
      if (req.method === "DELETE") {
        leads = [];
        return send({ id });
      }
      if (req.method === "PATCH") {
        leads[0].status = body.status;
        return send({ id });
      }
      res.setHeader("content-range", "0-0/" + leads.length);
      return send(leads);
    }
    case "finish_guidance_index": {
      const doc = docs.find((d) => d.id === body.p_id)!;
      doc.status = "ready";
      return send(true);
    }
    case "versions": {
      if (req.method === "POST") {
        const doc = {
          ...body,
          status: "draft",
          updated_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };
        docs.push(doc);
        return send(doc);
      }
      if (req.method === "PATCH") {
        const doc = docs.find(
          (d) => "eq." + d.id === url.searchParams.get("id"),
        )!;
        Object.assign(doc, body);
        return send(doc);
      }
      if (
        url.searchParams.get("status") === "eq.approved" &&
        url.searchParams.get("model")
      )
        return send(enabled ? [{ id }] : []);
      if (url.searchParams.get("id"))
        return send(
          docs.find((d) => "eq." + d.id === url.searchParams.get("id")),
        );
      const rows = docs.filter(
        (d) =>
          !url.searchParams.has("status") ||
          "eq." + d.status === url.searchParams.get("status"),
      );
      res.setHeader("content-range", "0-0/" + rows.length);
      return send(rows);
    }
    case "rules":
      return send(
        role === "admin"
          ? []
          : Array.from({ length: 4 }, (_, i) => ({
              id: String(i),
              title: i === 3 ? "SECRET FOURTH" : "Synthetic check " + i,
              field: "Widget " + i,
              operator: "gt",
              threshold: "1",
              other_field: null,
              severity: "Low",
              query: "Synthetic",
              approved: true,
              chunk_id: id,
            })),
      );
    case "reserve_usage":
    case "reserve_guest_usage":
      return send(true);
    case "match_guest_chunks":
      return send([
        { id, version_id: id, score: 1, location: "Page 1", text: "Synthetic" },
      ]);
    case "publish_guest_run":
      count = body.p_findings.length;
      run = {
        ...run,
        status: "complete",
        checked: 4,
        total: 4,
        finding_count: count,
        findings: body.p_findings.map((payload: unknown, i: number) => ({
          position: i + 1,
          payload,
        })),
      };
      return send(true);
    case "runs":
      if (req.method === "POST") {
        run = { ...body, id };
        return send({ id });
      }
      if (req.method === "DELETE") {
        run = undefined;
        return send({ id });
      }
      return send(
        run && "eq." + run.guest_id === url.searchParams.get("guest_id")
          ? [run]
          : [],
      );
    default:
      res.writeHead(404);
      res.end();
  }
});
test.beforeAll(async () => {
  if (!real)
    await new Promise<void>((resolve) =>
      server.listen(3198, "127.0.0.1", resolve),
    );
});
test.afterAll(() => {
  if (!real) server.close();
});
const origin = "http://127.0.0.1:3199";
const headers = { Origin: origin };
test("public navigation and protected admin routes", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/");
  await expect(page.locator("nav a")).toHaveText(["Checker", "Reports"]);
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByText("No reports available")).toBeVisible();
  for (const p of ["dashboard", "knowledge-base", "leads"]) {
    await page.goto("/admin/" + p);
    await expect(page).toHaveURL(/admin\/login/);
  }
  for (const p of ["admin", "leads/manage"]) {
    expect(
      (
        await page.request.post("/api/" + p, {
          headers,
          data: { action: "list" },
        })
      ).status(),
    ).toBe(401);
  }
  expect((await page.request.get("/knowledge-base")).status()).toBe(404);
  expect((await page.request.get("/admin/settings")).status()).toBe(404);
});
test("guest scan, locked findings, isolated report and early deletion", async ({
  page,
  browser,
}) => {
  test.skip(real);
  role = "member";
  enabled = false;
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Choose a file" }),
  ).toBeEnabled();
  const input = page.getByLabel("Choose a return");
  await input.setInputFiles({
    name: "bad.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByText("Choose a PDF or DOCX file.")).toBeVisible();
  await input.setInputFiles({
    name: "fixture.pdf",
    mimeType: "application/pdf",
    buffer: pdf([
      "Tax Year: 2099",
      ...[0, 1, 2, 3].map((i) => "Widget " + i + ": 2"),
    ]),
  });
  const scan = page.getByRole("button", { name: "Review return" });
  await expect(scan).toBeDisabled();
  await page.getByRole("checkbox").check();
  await scan.click();
  await expect(page.getByText("No approved guidance available")).toBeVisible({
    timeout: 15000,
  });
  enabled = true;
  await scan.click();
  await expect(page.getByText("1 locked")).toBeVisible({ timeout: 15000 });
  expect(count).toBe(4);
  expect(await page.content()).not.toContain("SECRET FOURTH");
  expect(
    (await page.context().cookies()).find((c) => c.name === "tsh_guest")
      ?.httpOnly,
  ).toBe(true);
  const stranger = await browser.newPage();
  await stranger.goto(origin + "/results");
  await expect(stranger.getByText("No reports available")).toBeVisible();
  expect(
    (
      await stranger.request.post(origin + "/api/review", {
        headers,
        data: { action: "delete", id },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await stranger.request.post(origin + "/api/leads", {
        headers,
        data: {
          country: "PK",
          number: "03001234567",
          consent: true,
          reportId: id,
        },
      })
    ).status(),
  ).toBe(403);
  await stranger.close();
  await page.getByRole("button", { name: "Finding locked" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  page.once("dialog", (d) => d.accept());
  await page.getByText("Delete report").click();
  await expect(page.getByText("No reports available")).toBeVisible({
    timeout: 10000,
  });
});
test("mobile sample modal validates and saves without unlocking", async ({
  page,
}) => {
  test.skip(real);
  leads = [];
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("link", { name: "View sample report" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(
    page.getByText("Sample-Return.pdf", { exact: true }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/Sample scenario/)).toHaveCount(0);
  const locked = page.getByRole("button", { name: "Finding locked" });
  await expect(locked).toHaveCount(2);
  await locked.first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Country code")).toHaveValue("PK");
  const phone = dialog.getByLabel("WhatsApp number", { exact: true });
  await phone.fill("12345");
  await dialog.getByRole("checkbox").check();
  const submit = dialog.getByRole("button", {
    name: "Request My Detailed Report",
  });
  await submit.click();
  await expect(dialog.getByText(/Enter a valid WhatsApp/)).toBeVisible();
  await phone.fill("03001234567");
  await submit.click();
  await expect(dialog.getByText(/Thank you!/)).toBeVisible();
  expect(leads[0].whatsapp_number).toBe("+923001234567");
  expect(leads[0].source).toBe("Sample");
  await dialog.getByText("Done").click();
  await expect(locked).toHaveCount(2);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
  expect(
    (
      await page.request.post("/api/leads", {
        headers,
        data: { country: "PK", number: "03001234567", consent: true },
      })
    ).status(),
  ).toBe(409);
});
test("administrator login, document upload, leads, CSV, logout", async ({
  page,
}) => {
  test.skip(real);
  role = "member";
  await page.goto("/admin/login");
  const signin = page.getByRole("button", { name: "Sign in" });
  await expect(signin).toBeEnabled();
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill("synthetic");
  await signin.click();
  await expect(page.getByText(/Administrator access required/)).toBeVisible();
  role = "admin";
  await signin.click();
  await expect(page).toHaveURL(/admin\/dashboard/, { timeout: 15000 });
  await expect(page.getByText("Total scans")).toBeVisible();
  await page.getByRole("link", { name: "Knowledge Base" }).click();
  await expect(page.getByText("No documents yet.")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Choose documents").setInputFiles(
    ["one", "two"].map((name) => ({
      name: name + ".pdf",
      mimeType: "application/pdf",
      buffer: pdf(["Tax Year: 2099", name + " > 1. Low"]),
    })),
  );
  await expect(page.getByRole("rowheader")).toHaveCount(2, { timeout: 20000 });
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(2);
  await page.getByRole("button", { name: "Approve" }).first().click();
  await expect(
    page.locator("td").getByText("Approved", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 820 });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  if (!leads.length)
    await page.request.post("/api/leads", {
      headers,
      data: { country: "PK", number: "03001234567", consent: true },
    });
  await page.getByRole("link", { name: "WhatsApp Leads" }).click();
  const stage = page.getByLabel(/Status for/);
  await expect(stage).toHaveValue("New");
  await stage.selectOption("Qualified");
  await expect(stage).toHaveValue("Qualified");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/csv$/);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("Delete lead").click();
  await expect(stage).toHaveCount(0);
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/admin\/login/);
});

test("disabled processing still permits admin drafts but no scans", async ({
  page,
}) => {
  test.skip(real || process.env.TSH_TEST_DRAFTS !== "1");
  role = "admin";
  expect(
    (
      await page.request.post("/api/session", {
        headers,
        data: { email: user.email, password: "synthetic" },
      })
    ).ok(),
  ).toBeTruthy();
  const file = {
    name: "draft.pdf",
    mimeType: "application/pdf",
    buffer: pdf(["Test draft"]),
  };
  const res = await page.request.post("/api/admin", {
    headers,
    multipart: { file },
  });
  expect(await res.json()).toEqual({ ok: true, status: "draft" });
  expect(docs[0].title).toBe("draft.pdf");
  expect(docs[0].year).toBe(null);
  expect(
    (
      await page.request.post("/api/review", {
        headers,
        multipart: { file, consent: "yes" },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/admin/knowledge-base");
  await expect(page.getByText("Draft · Pending indexing")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry processing" }),
  ).toBeDisabled();
});
