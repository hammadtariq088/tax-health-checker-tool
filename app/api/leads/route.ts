import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import {
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { z } from "zod";
import { endpoint, Problem, publicOrg, serviceDb } from "../../../lib/server";
import { guest } from "../../../lib/guest";
import { supabaseConfig } from "../../../lib/config";

const submission = z.strictObject({
  country: z.string().length(2),
  number: z.string().trim().min(5).max(32),
  consent: z.literal(true),
  reportId: z.uuid().optional(),
  website: z.literal("").optional(),
});

export async function POST(req: Request) {
  return endpoint(req, async () => {
    const { country, number, reportId } = submission.parse(await req.json());
    if (!isSupportedCountry(country))
      throw new Problem("Select a valid country code.");
    const phone = /^\+?[0-9 ()-]+$/.test(number)
      ? parsePhoneNumberFromString(number, {
          defaultCountry: country,
          extract: false,
        })
      : null;
    if (
      !phone?.isValid() ||
      phone.countryCallingCode !== getCountryCallingCode(country)
    )
      throw new Problem(
        "Enter a valid WhatsApp number for the selected country.",
      );

    const visitor = reportId ? await guest(false) : null;
    if (reportId && !visitor) throw new Problem("Report unavailable.", 403);
    const db = visitor?.db ?? serviceDb();
    const org = visitor?.org ?? (await publicOrg(db));
    // This signal is supplementary. The database enforces an organisation-wide ceiling too.
    const address = req.headers
      .get("x-forwarded-for")
      ?.split(",")
      .at(-1)
      ?.trim();
    const slot = createHmac("sha256", supabaseConfig()!.secret)
      .update(
        "lead:" +
          new Date().toISOString().slice(0, 10) +
          ":" +
          (address && isIP(address) ? address : "local"),
      )
      .digest()
      .readUInt16BE();
    const { data, error } = await db.rpc("submit_whatsapp_lead", {
      p_org: org,
      p_number: phone.number,
      p_code: "+" + phone.countryCallingCode,
      p_report: reportId ?? null,
      p_guest: visitor?.id ?? null,
      p_client: slot,
    });
    if (error)
      throw new Problem(
        "We could not save your request. Please try again.",
        503,
      );
    if (data === "limited")
      throw new Problem("Too many requests. Please try again later.", 429);
    if (data === "denied") throw new Problem("Report unavailable.", 403);
    if (data === "duplicate")
      throw new Problem(
        "A request for this number has already been received.",
        409,
      );
    if (data !== "accepted")
      throw new Problem("Unable to confirm your request.", 503);
    return { ok: true };
  });
}
