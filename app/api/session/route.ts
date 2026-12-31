import { z } from "zod";
import { session, endpoint, Problem } from "../../../lib/server";
export async function POST(req: Request) {
  return endpoint(req, async () => {
    const client = await session(true);
    const body = await req.json();
    if (body.logout === true) {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw new Problem("Unable to sign out.");
    } else {
      const credentials = z
        .object({ email: z.email(), password: z.string().min(1).max(256) })
        .parse(body);
      const { data, error } = await client.auth.signInWithPassword(credentials);
      if (error || !data.user)
        throw new Problem("Sign-in failed. Check your credentials.", 401);
      const membership = await client
        .from("memberships")
        .select("role")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (membership.data?.role !== "admin") {
        await client.auth.signOut({ scope: "local" });
        if (membership.error)
          throw new Problem(
            "Membership lookup failed. Check the database setup.",
            503,
          );
        throw new Problem("Administrator access required.", 403);
      }
    }
    return { ok: true };
  });
}
