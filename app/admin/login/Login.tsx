"use client";
import { useState, useEffect } from "react";
import { send } from "../../../lib/client";
export default function Login() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [error, setError] = useState("");
  return (
    <form
      method="post"
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        setReady(false);
        setError("");
        try {
          await send(
            "session",
            Object.fromEntries(new FormData(e.currentTarget)),
          );
          location.replace("/admin/dashboard");
        } catch (e) {
          setReady(true);
          setError(e instanceof Error ? e.message : "Sign-in failed.");
        }
      }}
    >
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <button disabled={!ready} className="button">
        Sign in
      </button>
      <span role="alert">{error}</span>
    </form>
  );
}
