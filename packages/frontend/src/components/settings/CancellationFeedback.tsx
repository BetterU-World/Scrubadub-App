import { useTranslation } from "react-i18next";

export const cancellationReasonLabels = {
  too_expensive: ["SCRUB is too expensive.", "SCRUB es demasiado caro."],
  not_ready: [
    "I'm not ready to use business management software yet.",
    "Todavía no estoy listo para usar un software de gestión empresarial.",
  ],
  too_complex: [
    "I found SCRUB difficult to set up or learn.",
    "Me resultó difícil configurar o aprender a usar SCRUB.",
  ],
  missing_features: [
    "SCRUB is missing a feature I need.",
    "A SCRUB le falta una función que necesito.",
  ],
  technical_issues: [
    "I experienced technical issues or bugs.",
    "Tuve problemas técnicos o errores.",
  ],
  business_fit: [
    "SCRUB doesn't fit how my business operates.",
    "SCRUB no se adapta a la forma en que funciona mi negocio.",
  ],
  switched_service: [
    "I'm switching to another software platform.",
    "Voy a cambiar a otra plataforma de software.",
  ],
  unused: [
    "I don't use SCRUB enough to justify keeping it.",
    "No uso SCRUB lo suficiente como para conservarlo.",
  ],
  business_changed: [
    "My business circumstances have changed.",
    "Las circunstancias de mi negocio han cambiado.",
  ],
  other: ["Other", "Otro"],
  prefer_not_to_say: ["Prefer not to say", "Prefiero no decirlo"],
} as const;
export type FeedbackValue = {
  reason: keyof typeof cancellationReasonLabels | "";
  comment: string;
};
const prompts: Record<string, [string, string]> = {
  missing_features: [
    "What feature were you looking for?",
    "¿Qué función buscabas?",
  ],
  switched_service: [
    "Which platform are you switching to?",
    "¿A qué plataforma vas a cambiar?",
  ],
  technical_issues: [
    "What issues did you experience?",
    "¿Qué problemas tuviste?",
  ],
  too_complex: [
    "What part of getting started was difficult?",
    "¿Qué parte de la configuración inicial te resultó difícil?",
  ],
  too_expensive: [
    "What would make SCRUB a better value for your business?",
    "¿Qué haría que SCRUB ofreciera más valor para tu negocio?",
  ],
};
export function CancellationFeedback({
  value,
  onChange,
  disabled,
}: {
  value: FeedbackValue;
  onChange: (value: FeedbackValue) => void;
  disabled: boolean;
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith("es") ? 1 : 0;
  return (
    <fieldset
      disabled={disabled}
      className="mb-4 min-w-0 space-y-3 rounded-lg border border-gray-300 p-4"
    >
      <legend className="px-1 font-semibold">
        {lang ? "Tu opinión es opcional" : "Optional cancellation feedback"}
      </legend>
      <p className="font-medium">
        {lang ? "Sentimos que te vayas." : "We're sorry to see you go."}
      </p>
      <p className="text-sm text-gray-600">
        {lang
          ? "Trabajamos constantemente para mejorar SCRUB. Si deseas compartirlo, nos gustaría saber qué influyó en tu decisión de cancelar. Tus comentarios nos ayudan a mejorar la experiencia de empresas de limpieza como la tuya."
          : "We're constantly working to improve SCRUB. If you're comfortable sharing, we'd love to understand what influenced your decision to cancel. Your feedback helps us build a better experience for cleaning businesses like yours."}
      </p>
      <label
        className="block text-sm font-medium"
        htmlFor="cancellation-reason"
      >
        {lang ? "Motivo (opcional)" : "Reason (optional)"}
      </label>
      <select
        id="cancellation-reason"
        className="input w-full min-w-0 min-h-11"
        value={value.reason}
        onChange={(e) =>
          onChange({
            ...value,
            reason: e.target.value as FeedbackValue["reason"],
          })
        }
      >
        <option value="">
          {lang
            ? "Selecciona un motivo o continúa sin responder"
            : "Select a reason or skip"}
        </option>
        {Object.entries(cancellationReasonLabels).map(([key, labels]) => (
          <option key={key} value={key}>
            {labels[lang]}
          </option>
        ))}
      </select>
      <label
        className="block text-sm font-medium"
        htmlFor="cancellation-comment"
      >
        {prompts[value.reason]?.[lang] ??
          (lang
            ? "¿Hay algo más que quieras contarnos?"
            : "Is there anything else you'd like us to know?")}{" "}
        {lang ? "(opcional)" : "(optional)"}
      </label>
      <textarea
        id="cancellation-comment"
        rows={3}
        maxLength={2000}
        className="input w-full"
        value={value.comment}
        onChange={(e) => onChange({ ...value, comment: e.target.value })}
        placeholder={
          lang
            ? "Cuéntanos qué podríamos mejorar, qué faltaba o cualquier otra cosa que influyó en tu decisión."
            : "Tell us what we could improve, what was missing, or anything else that influenced your decision."
        }
      />
      <p className="text-xs text-gray-600">
        {lang
          ? "Puedes cancelar sin responder. Los comentarios se comparten solo con el equipo de administración de SCRUB."
          : "You can cancel without answering. Feedback is shared only with SCRUB administrators."}
      </p>
    </fieldset>
  );
}
