export function publicText(value: string | undefined, max: number, required = false) {
  const text = value?.trim() ?? "";
  if ((required && !text) || text.length > max) throw new Error("Please check the required fields and text length");
  return text;
}
export function publicEmail(value: string) {
  const email = publicText(value, 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Please enter a valid email address");
  return email;
}
