import { useTranslation } from "react-i18next";
import { intakeLinks } from "@/lib/intakeLinks";
import { useState, useMemo } from "react";
import {
  Copy,
  Check,
  ExternalLink,
  QrCode,
  MessageSquare,
  Globe,
  ClipboardCheck,
  UserPlus,
} from "lucide-react";
import qrcode from "qrcode-generator";

interface ShareKitProps {
  slug: string | null;
  applicationsEnabled?: boolean;
  websitePublished?: boolean;
  publicRequestToken: string | null;
  brandName: string;
}

export function ShareKit({ slug, publicRequestToken, brandName, applicationsEnabled = true, websitePublished = true }: ShareKitProps) {
  const { t } = useTranslation();
  const { website: siteUrl, request: requestUrl, application: cleanerUrl } = intakeLinks(publicRequestToken, slug);

  return (
    <div className="card mt-6">
      <h3 className="text-base font-semibold text-gray-900 mb-4">
        {t("connectSite.ready")}
      </h3>

      <div className="space-y-4">
        {websitePublished && siteUrl && <ShareRow
          icon={Globe}
          label={t("connectSite.website")}
          url={siteUrl}
        />}
        {requestUrl ? (
          <ShareRow
            icon={ClipboardCheck}
            label={t("connectSite.request")}
            url={requestUrl}
            caption={`${t("connectSite.request")} — ${brandName}: ${requestUrl}`}
          />
        ) : (
          <div className="border border-gray-200 rounded-lg p-3">
            <div className="flex items-center gap-3">
              <div className="p-1.5 rounded bg-gray-100 text-gray-400 flex-shrink-0">
                <ClipboardCheck className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-700">
                  {t("connectSite.request")}
                </p>
                <p className="text-xs text-gray-400 flex items-center gap-1">

                  {t("connectSite.generating")}
                </p>
              </div>
            </div>
          </div>
        )}
        {applicationsEnabled && cleanerUrl && <ShareRow
          icon={UserPlus}
          label={t("connectSite.application")}
          url={cleanerUrl}
          caption={`${t("connectSite.application")} — ${brandName}: ${cleanerUrl}`}
        />}
      </div>
    </div>
  );
}

// ── QR code helper ───────────────────────────────────────────────────

function generateQrDataUrl(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createDataURL(4, 0);
}

// ── Share row ────────────────────────────────────────────────────────

function ShareRow({
  icon: Icon,
  label,
  url,
  caption,
}: {
  icon: typeof Globe;
  label: string;
  url: string;
  caption?: string;
}) {
  const { t } = useTranslation();
  const [copyError, setCopyError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const qrSrc = useMemo(() => (showQr ? generateQrDataUrl(url) : ""), [showQr, url]);

  const copy = async (value: string, captionCopy = false) => {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(value);
      (captionCopy ? setCopiedCaption : setCopied)(true);
      setTimeout(() => (captionCopy ? setCopiedCaption : setCopied)(false), 2000);
    } catch { setCopyError(true); }
  };
  const handleCopy = () => copy(url);
  const handleCopyCaption = () => caption && copy(caption, true);

  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <div className="flex items-center gap-3">
        <div className="p-1.5 rounded bg-gray-100 text-gray-500 flex-shrink-0">
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-700">{label}</p>
          <p className="break-all text-xs text-primary-600">{url}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-2">
        <button
          type="button"
          onClick={handleCopy}
          className="btn-secondary touch-target flex items-center gap-1.5 text-xs px-3"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {t(copied ? "connectSite.copied" : "connectSite.copy")}
        </button>

        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary touch-target flex items-center gap-1.5 text-xs px-3"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          {t("connectSite.open")}
        </a>

        <button
          type="button"
          onClick={() => setShowQr((p) => !p)}
          className="btn-secondary touch-target flex items-center gap-1.5 text-xs px-3"
        >
          <QrCode className="w-3.5 h-3.5" />
          {t(showQr ? "connectSite.hideQr" : "connectSite.qr")}
        </button>

        {caption && (
          <button
            type="button"
            onClick={handleCopyCaption}
            className="btn-secondary touch-target flex items-center gap-1.5 text-xs px-3"
          >
            {copiedCaption ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <MessageSquare className="w-3.5 h-3.5" />
            )}
            {t(copiedCaption ? "connectSite.copied" : "connectSite.caption")}
          </button>
        )}
      </div>

      {copyError && <p role="alert" className="mt-2 text-sm text-red-700">{t("connectSite.copyError")}</p>}
      {showQr && qrSrc && (
        <div className="mt-3 flex justify-center">
          <img
            src={qrSrc}
            alt={`QR code for ${label}`}
            className="w-36 h-36 border border-gray-200 rounded"
          />
        </div>
      )}
    </div>
  );
}
