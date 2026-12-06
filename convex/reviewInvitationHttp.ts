import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
export const invitationEvents = httpAction(async (ctx, request) => {
  if (Number(request.headers.get("content-length")) > 65536)
    return new Response("Too large", { status: 413 });
  const payload = await request.text();
  if (payload.length > 65536) return new Response("Too large", { status: 413 });
  const id = request.headers.get("svix-id"),
    timestamp = request.headers.get("svix-timestamp"),
    signature = request.headers.get("svix-signature");
  if (
    !id ||
    id.length > 200 ||
    !timestamp ||
    !signature ||
    signature.length > 2000
  )
    return new Response("Invalid signature", { status: 400 });
  const valid = await ctx.runAction(internal.reviewInvitationActions.webhook, {
    payload,
    id,
    timestamp,
    signature,
  });
  return new Response(valid ? "OK" : "Invalid event", {
    status: valid ? 200 : 400,
  });
});
export const invitationUnsubscribe = httpAction(async (ctx, request) => {
  const url = new URL(request.url),
    token = url.searchParams.get("t") ?? "",
    es = url.searchParams.get("lang") === "es";
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  };
  if (!/^[a-f0-9]{64}$/.test(token))
    return new Response(es ? "Enlace no disponible" : "Link unavailable", {
      status: 400,
      headers,
    });
  if (request.method === "POST") {
    await ctx.runMutation(internal.reviewInvitationPreferences.unsubscribe, {
      token,
    });
    return new Response(
      es
        ? "Preferencia actualizada. No recibirás más invitaciones de esta empresa."
        : "Preference updated. You will receive no more review invitations from this company.",
      { headers },
    );
  }
  return new Response(
    `<!doctype html><html lang="${es ? "es" : "en"}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:18px system-ui;max-width:38rem;margin:2rem auto;padding:1rem}button{min-height:48px;padding:.7rem 1.2rem;font:inherit}</style><title>${es ? "Cancelar invitaciones" : "Unsubscribe"}</title><h1>${es ? "Cancelar invitaciones a reseñas" : "Unsubscribe from review invitations"}</h1><p>${es ? "Sin iniciar sesión. No afecta tu servicio ni el consentimiento de publicación." : "No login required. This does not affect your service or testimonial consent."}</p><form method="POST"><button type="submit">${es ? "Cancelar invitaciones" : "Unsubscribe"}</button></form></html>`,
    { headers },
  );
});
