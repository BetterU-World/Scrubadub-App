import { useState, FormEvent } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Link, useLocation } from "wouter";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { toFriendlyMessage } from "@/lib/friendlyError";

/** @deprecated ownerType param kept for backward-compat with old landing links */

export function SignupPage() {
  const { signUp } = useAuth();
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 10) {
      setError(t("auth.passwordMinLength"));
      return;
    }
    setLoading(true);
    try {
      await signUp({ email, password, name, companyName });
      const plan = new URLSearchParams(window.location.search).get("plan");
      setLocation(plan === "solo" || plan === "team" || plan === "pro" ? `/billing/recovery?plan=${plan}` : "/");
    } catch (err: any) {
      setError(toFriendlyMessage(err, t("feedback.unexpectedError"), t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="absolute top-4 right-4">
        <LanguageSwitcher />
      </div>
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <img src="/logo-icon.png" alt="SCRUB" className="w-12 h-12 mx-auto mb-3" />
          <img src="/logo-word.png" alt="SCRUB" className="h-8 w-auto mx-auto" />
          <p className="text-gray-500 mt-2">
            {t("auth.signupSubtitle")}
          </p>
        </div>

        <div className="card">
          <h2 className="text-xl font-semibold mb-2">{t("auth.createBusinessAccount")}</h2>
          <p className="mb-6 text-sm text-gray-500">{t("auth.signupHelper")}</p>

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t("auth.yourName")} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                className="input-field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder={t("auth.namePlaceholder")}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t("auth.companyName")} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                className="input-field"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
                placeholder={t("auth.companyPlaceholder")}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t("auth.email")} <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                className="input-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder={t("auth.emailPlaceholder")}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t("auth.password")} <span className="text-red-500">*</span>
              </label>
              <PasswordInput
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="new-password"
                placeholder={t("auth.passwordNewPlaceholder")}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full flex items-center justify-center gap-2"
            >
              {loading && <LoadingSpinner size="sm" />}
              {t("auth.createAccount")}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-gray-500">
            {t("auth.haveAccount")}{" "}
            <Link href="/login" className="text-primary-600 font-medium hover:text-primary-700">
                {t("auth.signIn")}
            </Link>
          </p>
          <p className="mt-3 text-center text-xs text-gray-500">{t("auth.clientAccessNote")}</p>
        </div>
      </div>
    </div>
  );
}
