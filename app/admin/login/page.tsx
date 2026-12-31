import { supabaseConfig } from "../../../lib/config";
import Login from "./Login";
export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <section className="panel adminLogin">
      <a href="/" aria-label="Return to checker">
        <img src="/logo.png" width="145" height="60" alt="Tax Support Hub" />
      </a>
      <h1>Administrator sign in</h1>
      {supabaseConfig() ? (
        <Login />
      ) : (
        <p>
          Supabase is not configured. Set the project URL and both keys in
          .env.local, then restart the development server.
        </p>
      )}
    </section>
  );
}
