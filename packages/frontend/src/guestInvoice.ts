import "./guestInvoice.css";
import type { guestProjection } from "../../../convex/lib/guestInvoice";

type Invoice = Awaited<ReturnType<typeof guestProjection>>;
let secret = location.hash.slice(1);
const result = new URLSearchParams(location.search).get("invoice_payment");
const billingReturn = !secret && (result === "processing" || result === "cancel")
  ? "/client/billing?invoice_payment=" + result : null;
history.replaceState(null, "", location.pathname);

const page = document.querySelector("article")!;
const language = document.querySelector<HTMLButtonElement>("#language")!;
let spanish = navigator.language.startsWith("es");
const tr = (en: string, es: string) => spanish ? es : en;
const money = (cents: number) => new Intl.NumberFormat(tr("en-US", "es-US"), { style: "currency", currency: "USD" }).format(cents / 100);
const date = (value?: string) => value ? new Date(value + "T12:00:00Z").toLocaleDateString(tr("en-US", "es-US"), { dateStyle: "medium", timeZone: "UTC" }) : "";
const services: Record<string, [string,string]> = {
  standard: ["Standard cleaning", "Limpieza estándar"], deep_clean: ["Deep cleaning", "Limpieza profunda"],
  turnover: ["Turnover cleaning", "Limpieza entre estancias"], move_in_out: ["Move-in/out cleaning", "Limpieza de mudanza"],
  post_construction: ["Post-construction cleaning", "Limpieza de obra"], maintenance: ["Maintenance", "Mantenimiento"],
};
const store = (key: string, value?: string) => {
  try {
    if (value !== undefined) sessionStorage.setItem(key, value);
    return sessionStorage.getItem(key) || "";
  } catch { return ""; }
};
let proof = secret ? "" : store("invoice-tab");
let invoice: Invoice | undefined;
let busy = false;
let failed = false;
let refreshing = false;
let polls = 0;
const site = String(import.meta.env.VITE_CONVEX_URL).replace(/\.convex\.cloud$/, ".convex.site");
async function request(operation: "open" | "read" | "pay", token: string) {
  const response = await fetch(site + "/invoice-access", {
    method: "POST", body: operation + ":" + token, credentials: "omit", cache: "no-store",
    redirect: "error", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = "", style = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = style;
  parent.append(element);
  return element;
}

function render() {
  language.textContent = tr("Español", "English");
  document.documentElement.lang = tr("en", "es");
  document.title = tr("Invoice", "Factura");
  page.replaceChildren();
  page.setAttribute("aria-busy", String(busy));
  if (!invoice) {
    if (billingReturn) {
      // An existing guest-route Checkout can be resumed from Billing in another tab.
      // Without a proof or navigation hint, offer both recovery paths without inferring payment.
      add(page, "h1", tr("Check invoice status", "Consulta el estado de la factura"));
      add(page, "p", tr("Reopen your invoice email or return to the client portal to check your payment.",
        "Vuelve a abrir el correo de la factura o regresa al portal del cliente para consultar tu pago."));
      add(page, "a", tr("Return to Billing", "Volver a Facturación")).href = billingReturn;
      return;
    }
    add(page, "h1", tr("Invoice unavailable", "Factura no disponible"));
    add(page, "p", tr("Reopen the latest invoice email. If the link has expired or been disabled, ask the business for a new one.",
      "Abre el último correo de la factura. Si el enlace venció o se desactivó, solicita otro a la empresa."));
    return;
  }
  const data = invoice;
  const header = add(page, "header");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "44"); svg.setAttribute("height", "44"); svg.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(svg.namespaceURI, "path");
  shape.setAttribute("d", "M0 0H44V44H0Z M22 5Q22 22 5 22Q22 22 22 39Q22 22 39 22Q22 22 22 5Z");
  shape.setAttribute("fill-rule", "evenodd"); shape.setAttribute("fill", data.color || "#06705c");
  svg.append(shape); header.append(svg);
  add(header, "h1", data.business);
  add(page, "h2", tr("Invoice ", "Factura ") + data.number);
  add(page, "p", tr("Service date · ", "Fecha del servicio · ") + date(data.date));
  const lines = add(page, "section");
  const row = (parent: HTMLElement, label: string, amount: number, total = false) => {
    const line = add(parent, "div", "", total ? "row total" : "row");
    add(line, "span", label); add(line, "strong", money(amount));
  };
  row(lines, tr(...(services[data.service || ""] || ["Cleaning", "Limpieza"])), data.base!);
  for (const line of data.lines) row(lines, line.name, line.cents);
  const summary = add(page, "section");
  row(summary, "Total", data.total, true);
  if (data.due && data.state !== "paid") add(summary, "p", tr("Due ", "Vence el ") + date(data.due));
  const status = add(page, "aside");
  const paid = data.state === "paid";
  const review = data.state === "attention";
  const cancelled = result === "cancel" && data.state === "processing";
  const processing = data.state === "processing" && !cancelled;
  const waiting = processing && (result === "processing" || store("invoice-wait") === "yes");
  const unavailable = !data.pay || failed;
  add(status, "strong", paid ? tr("Payment confirmed", "Pago confirmado") :
    review ? tr("Payment needs review", "Pago en revisión") :
    cancelled ? tr("Checkout cancelled", "Pago cancelado") :
    processing ? tr("Payment in progress", "Pago en curso") :
    unavailable ? tr("Online payment unavailable", "Pago en línea no disponible") :
    tr("Ready to pay", "Lista para pagar"));
  add(status, "p", paid ? tr("Thank you. No further payment is due.", "Gracias. No hay saldo pendiente.") :
    review ? tr("Contact the business before paying again.", "Contacta a la empresa antes de volver a pagar.") :
    waiting || (processing && unavailable) ? tr("Waiting for confirmation. Please do not pay again.", "Esperando confirmación. No vuelvas a pagar.") :
    unavailable ? tr("Contact the business to arrange payment directly.", "Contacta a la empresa para acordar el pago.") :
    tr("Secure card payment with Stripe. No SCRUB account needed.", "Pago seguro con tarjeta en Stripe. No necesitas cuenta de SCRUB."));
  if (data.pay && !waiting && !failed) {
    const pay = add(page, "button", (processing || cancelled ? tr("Resume payment · ", "Continuar pago · ") : tr("Pay ", "Pagar ")) + money(data.total));
    pay.disabled = busy;
    pay.onclick = async () => {
      if (busy) return;
      busy = true; render();
      try {
        const { url } = await request("pay", proof);
        if (new URL(url).origin !== "https://checkout.stripe.com") throw Error("Unavailable");
        store("invoice-origin", "guest");
        store("invoice-wait", "");
        location.assign(url);
      } catch { busy = false; failed = true; await refresh(); }
    };
  }
  if (data.email || data.phone) {
    const contact = add(page, "section");
    add(contact, "strong", tr("Questions?", "¿Preguntas?"));
    if (data.email) add(add(contact, "div"), "a", data.email).href = "mailto:" + encodeURIComponent(data.email).replace("%40", "@");
    if (data.phone) add(contact, "a", data.phone).href = "tel:" + data.phone.replace(/[^+0-9]/g, "");
  }
}

async function refresh() {
  if (refreshing || busy) return;
  refreshing = true;
  try {
    if (!secret && !proof) throw Error("Missing");
    const response = await request(secret ? "open" : "read", secret || proof);
    if (response.proof) {
      proof = response.proof;
      store("invoice-tab", proof);
    }
    invoice = response.invoice;
    if (result === "processing" && invoice?.state === "processing") store("invoice-wait", "yes");
    else if (result === "cancel" || invoice?.state !== "processing") store("invoice-wait", "");
  } catch { invoice = undefined; }
  finally { secret = ""; refreshing = false; render(); }
  if (invoice?.state === "processing" && store("invoice-wait") === "yes" && polls++ < 15) {
    setTimeout(refresh, 4000);
  }
}
language.onclick = () => { spanish = !spanish; render(); };
window.addEventListener("hashchange", () => {
  if (location.hash) location.reload();
});
window.addEventListener("pageshow", event => { if (event.persisted) { busy = false; void refresh(); } });
window.addEventListener("pagehide", () => { page.replaceChildren(); });
if (billingReturn && store("invoice-origin") === "portal") {
  location.replace(billingReturn);
} else {
  if (secret) { store("invoice-wait", ""); store("invoice-tab", ""); store("invoice-origin", "guest"); }
  void refresh();
}