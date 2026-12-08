export function collaborationMessage(
  error: unknown,
  t: (key: string) => string,
) {
  const code =
    typeof error === "object" && error !== null && "data" in error
      ? error.data
      : undefined;
  return t(
    typeof code === "string" && code.startsWith("collaboration.errors.")
      ? code
      : "collaboration.errors.save",
  );
}
