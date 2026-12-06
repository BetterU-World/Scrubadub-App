/** Shared honest invitation copy; gated delivery adds postal and unsubscribe details. */
export function reviewInvitation(input: {
  companyName: string;
  language: "en" | "es";
  destination: string;
}) {
  if (
    !/^\/(?:client\/services\?reviewJob=[A-Za-z0-9_%.-]+|c\/review\/[a-f0-9]{40})$/.test(
      input.destination,
    )
  )
    throw Error("Invalid review destination");
  const company = input.companyName
    .replace(/[\r\n<>]/g, " ")
    .trim()
    .slice(0, 150);
  const es = input.language === "es";
  return {
    subject: es
      ? `Comparte tu opinión con ${company}`
      : `Share your feedback with ${company}`,
    text: es
      ? `${company} te invita a compartir una reseña honesta. Es opcional y no afecta tu servicio. No se publicará sin tu consentimiento separado.`
      : `${company} invites you to share an honest review. This is optional and does not affect your service. It will not be published without your separate consent.`,
    destination: input.destination,
  };
}
