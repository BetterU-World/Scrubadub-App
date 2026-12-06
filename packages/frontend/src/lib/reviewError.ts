/** Read only explicit review error codes, including nested Convex transport data. */
export function reviewErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("data" in error)) return;
  let data: unknown = error.data;
  for (let depth = 0; depth < 3 && typeof data === "string"; depth++) {
    try {
      data = JSON.parse(data);
    } catch {
      return;
    }
  }
  return data &&
    typeof data === "object" &&
    "code" in data &&
    typeof data.code === "string"
    ? data.code
    : undefined;
}
