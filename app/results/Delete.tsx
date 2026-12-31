"use client";
import { useEffect, useState } from "react";
import { send } from "../../lib/client";
export function Delete({ id, expires }: { id: string; expires: string }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setReady(true);
    const timer = setTimeout(
      () => location.reload(),
      Math.max(0, Date.parse(expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  return (
    <button
      disabled={!ready}
      onClick={async () => {
        if (!confirm("Delete this report and all findings?")) return;
        try {
          await send("review", { action: "delete", id });
          location.reload();
        } catch {
          setError(true);
        }
      }}
    >
      {error ? "Could not delete. Retry" : "Delete report"}
    </button>
  );
}
