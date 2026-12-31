import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { retentionHours } from "./config";
import { Problem, publicOrg, serviceDb } from "./server";

const rateLimit = () =>
  new Problem("Usage limit reached or unavailable. Try again later.", 429);

// Only mutation handlers pass true. Reads never mint a cookie or extend access.
export async function guest(create: boolean) {
  const jar = await cookies();
  const host = (await headers()).get("host") ?? "";
  const secure = !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const name = secure ? "__Host-tsh_guest" : "tsh_guest";
  const cookie = jar.get(name)?.value;
  const token = cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie) ? cookie : null;
  if (!token && !create) return null;
  const db = serviceDb();
  const org = await publicOrg(db);
  const resolve = async (value: string, hours: number) => {
    const { data, error } = await db.rpc("guest_session", {
      p_org: org,
      p_hash: createHash("sha256").update(value).digest("hex"),
      p_hours: hours,
    });
    if (error)
      throw new Problem("Guest sessions are unavailable. Please retry.", 503);
    return data as string | null;
  };
  // Do not adopt arbitrary values from the client, even when they look valid.
  const existing = token ? await resolve(token, 0) : null;
  if (!create) return existing ? { db, org, id: existing } : null;
  const value =
    existing && token ? token : randomBytes(32).toString("base64url");
  const hours = retentionHours() + 1;
  const id = await resolve(value, hours);
  if (!id) throw rateLimit();
  jar.set(name, value, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: hours * 3600,
  });
  return { db, org, id };
}

export async function reserveGuest(
  { db, org, id }: NonNullable<Awaited<ReturnType<typeof guest>>>,
  units: number,
  runs = 0,
) {
  const { data, error } = await db.rpc("reserve_guest_usage", {
    p_guest: id,
    p_org: org,
    p_units: units,
    p_runs: runs,
  });
  if (error || !data) throw rateLimit();
}
