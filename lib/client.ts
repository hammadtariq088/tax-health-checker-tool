export async function send<T = unknown>(
  path: string,
  body: object,
): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch("/api/" + path, {
    method: "POST",
    body: form ? body : JSON.stringify(body),
    headers: form ? {} : { "Content-Type": "application/json" },
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Please try again.");
  return data;
}
