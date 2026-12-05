import { Component, ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import * as Sentry from "@sentry/react";
import { isStaffSessionError } from "@/lib/staffSessionError";
import { useTranslation } from "react-i18next";

function DefaultErrorFallback() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center justify-center min-h-[50vh] text-center p-6">
      <AlertTriangle className="w-12 h-12 text-red-400 mb-4" aria-hidden="true" />
      <h2 className="text-lg font-semibold text-gray-900 mb-2">{t("common.somethingWentWrong")}</h2>
      <p className="text-sm text-gray-500 mb-4">{t("common.unexpectedError")}</p>
      <div className="flex flex-col sm:flex-row gap-3">
        <button onClick={() => window.location.reload()} className="btn-primary touch-target">{t("common.reloadPage")}</button>
        <a href="/" className="btn-secondary touch-target">{t("common.returnToWorkspace")}</a>
      </div>
    </div>
  );
}

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  recoverStaffSession?: boolean;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    if (this.props.recoverStaffSession && isStaffSessionError(error)) return;
    Sentry.captureException(error, { extra: { componentStack: errorInfo.componentStack } });
  }

  render() {
    if (this.state.hasError) {
      if (this.props.recoverStaffSession && isStaffSessionError(this.state.error)) throw this.state.error;
      if (this.props.fallback) return this.props.fallback;
      return <DefaultErrorFallback />;
    }

    return this.props.children;
  }
}
