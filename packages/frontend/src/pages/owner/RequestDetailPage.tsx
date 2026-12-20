import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useState, useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { selectRequestWalkthrough } from "../../../../../convex/lib/walkthroughSelection";
import { useAuth } from "@/hooks/useAuth";
import { isOptionalAgreementSetupAction } from "@/lib/pipelineActionPresentation";
import { toFriendlyMessage } from "@/lib/friendlyError";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { ServiceAgreementCard } from "@/components/owner/ServiceAgreementCard";
import { WalkthroughCard } from "@/components/owner/WalkthroughCard";
import { ProposalEditor } from "@/components/owner/ProposalEditor";
import { RequestProposalAction } from "@/components/owner/RequestProposalAction";
import { SmartEstimateBuilder } from "@/components/owner/SmartEstimateBuilder";
import { ProposalReviewItems } from "@/components/owner/ProposalReviewItems";
import { ProposalContentView } from "@/components/ProposalContentView";
import { EMPTY_PROPOSAL_FORM, proposalFormFromRecord, proposalFormIsDirty } from "@/components/owner/proposalEditorModel";
import type { ProposalForm } from "@/components/owner/proposalEditorModel";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { ServiceAgreementStatusBadge } from "@/components/ui/ServiceAgreementStatusBadge";
import { RequestScheduleConfirmation } from "@/components/owner/RequestScheduleConfirmation";
import { ServicePricingPanel } from "@/components/owner/ServicePricingPanel";
import {
  User,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Clock,
  FileText,
  XCircle,
  Briefcase,
  Building2,
  Check,
  Link2,
  Copy,
  Star,
  MessageSquare,
  PhoneOutgoing,
  Archive,
  Save,
  X,
  AlertCircle,
  Sparkles,
  Send,
  ClipboardCheck,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";

function leadPipelineStorageKey(userId: string) {
  return `scrubadub.request-details.lead-pipeline.${userId}`;
}

function loadLeadPipelineExpanded(userId?: string) {
  if (!userId) return true;
  try {
    const saved = localStorage.getItem(leadPipelineStorageKey(userId));
    return saved === null ? true : saved === "true";
  } catch {
    return true;
  }
}

export function RequestDetailPage() {
  const { user, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const displayError = (error: unknown, fallback = t("feedback.unexpectedError")) => {
    console.error("Request action failed", error);
    return toFriendlyMessage(error, fallback, t);
  };
  const params = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const estimateAuth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const estimateAccess = useQuery(api.queries.smartEstimatePreview.access, estimateAuth ?? "skip");
  const quickEstimateAllowed = useQuery(api.queries.smartEstimatePreview.quickAccess, estimateAuth ?? "skip");
  const [estimateEntry, setEstimateEntry] = useState<{ requestId: Id<"clientRequests">; walkthroughId?: Id<"walkthroughs"> }>();
  const canAssign = user?.role === "owner" || user?.canAssignCleaners === true;
  const canManageClients = user?.role === "owner" || user?.canManageClients === true;

  const request = useQuery(
    api.queries.clientRequests.getRequestById,
    params.id && user && sessionToken
      ? { id: params.id as Id<"clientRequests">, userId: user._id, sessionToken }
      : "skip"
  );
  useEffect(() => {
    if (request?.requestContext === "existing_client_service_request" && !new URLSearchParams(window.location.search).has("advanced")) {
      setLocation(`/jobs/requests/${request._id}`);
    }
  }, [request, setLocation]);

  const updateStatus = useMutation(
    api.mutations.clientRequests.updateRequestStatus
  );
  const createProperty = useMutation(
    api.mutations.clientRequests.createPropertyFromRequest
  );

  const generatePortalLink = useMutation(
    api.mutations.clientRequests.generateClientPortalLink
  );
  const archiveRequest = useMutation(
    api.mutations.clientRequests.archiveClientRequest
  );
  const updateLeadNotesMut = useMutation(
    api.mutations.clientRequests.updateLeadNotes
  );
  const updateNextFollowUpMut = useMutation(
    api.mutations.clientRequests.updateNextFollowUp
  );
  const updateLeadDetailsMut = useMutation(
    api.mutations.clientRequests.updateLeadDetails
  );
  const createClientRelationshipFromLead = useMutation(
    (api as any).mutations.clientRelationships.createFromClientRequest
  );
  const createProposal = useMutation(
    (api as any).mutations.proposals.createProposalFromLead
  );
  const createAgreement = useMutation((api as any).mutations.serviceAgreements.createDraftFromAcceptedProposal);
  const updateProposalMut = useMutation((api as any).mutations.proposals.updateProposal);
  const addCatalogAddOnLine = useMutation((api as any).mutations.proposals.addCatalogAddOnLine);
  const addCustomAddOnLine = useMutation((api as any).mutations.proposals.addCustomAddOnLine);
  const updateAddOnLine = useMutation((api as any).mutations.proposals.updateAddOnLine);
  const removeAddOnLine = useMutation((api as any).mutations.proposals.removeAddOnLine);
  const returnProposalToDraft = useMutation((api as any).mutations.proposals.returnProposalToDraft);
  const markProposalSent = useMutation((api as any).mutations.proposals.markProposalSent);
  const markProposalAccepted = useMutation(
    (api as any).mutations.proposals.markProposalAccepted
  );
  const markProposalDeclined = useMutation(
    (api as any).mutations.proposals.markProposalDeclined
  );
  const sendProposalEmail = useAction(
    (api as any).proposalDeliveryActions.sendProposal
  );
  const inviteClientFromRequest = useAction(
    (api as any).clientAuthActions.inviteClientFromRequest
  );
  const createCommercialAccount = useMutation(
    (api as any).mutations.commercialAccounts.create
  );
  const updateCommercialAccount = useMutation(
    (api as any).mutations.commercialAccounts.update
  );

  const proposal = useQuery(
    (api as any).queries.proposals.getProposalByClientRequest,
    params.id && user && sessionToken
      ? {
          userId: user._id,
          sessionToken,
          clientRequestId: params.id as Id<"clientRequests">,
        }
      : "skip"
  );
  const serviceAgreement = useQuery(
    (api as any).queries.serviceAgreements.getByProposal,
    proposal?.status === "accepted" && user
      ? { userId: user._id, sessionToken, proposalId: proposal._id }
      : "skip"
  );
  const leadWalkthroughs = useQuery(
    (api as any).queries.walkthroughs.listByClientRequest,
    params.id && user ? { userId: user._id, sessionToken, clientRequestId: params.id as Id<"clientRequests"> } : "skip"
  );
  const eligibleProposalWalkthroughs = (leadWalkthroughs ?? []).filter((item: any) =>
    item.appointmentStatus !== "cancelled" && !item.proposalId &&
    (item.status === "completed" || item.status === "proposal_created")
  );
  const displayedWalkthrough: any = selectRequestWalkthrough(leadWalkthroughs ?? []);
  const [openedSavedEstimate, setOpenedSavedEstimate] = useState(false);
  useEffect(() => {
    if (!openedSavedEstimate && request && quickEstimateAllowed &&
        new URLSearchParams(window.location.search).get("estimate") === "1") {
      setEstimateEntry({ requestId: request._id });
      setOpenedSavedEstimate(true);
    }
  }, [openedSavedEstimate, request, quickEstimateAllowed]);
  const showAssessmentPicker = eligibleProposalWalkthroughs.length > 1 ||
    (eligibleProposalWalkthroughs.length === 1 && eligibleProposalWalkthroughs[0]._id !== displayedWalkthrough?._id);
  const commercialAccount = useQuery(
    (api as any).queries.commercialAccounts.getByProposal,
    proposal && user
      ? {
          userId: user._id,
          sessionToken,
          proposalId: proposal._id,
        }
      : "skip"
  );
  const commercialEligibility = useQuery(
    (api as any).queries.commercialAccounts.getEligibilityForRequest,
    params.id && user && sessionToken
      ? {
          userId: user._id,
          sessionToken,
          clientRequestId: params.id as Id<"clientRequests">,
        }
      : "skip"
  );
  const managers = useQuery(
    api.queries.employees.getManagers,
    canAssign && proposal?.status === "accepted" && user?.companyId && sessionToken
      ? { companyId: user.companyId, userId: user._id, sessionToken }
      : "skip"
  );
  const cleaners = useQuery(
    api.queries.employees.getCleaners,
    canAssign && proposal?.status === "accepted" && user?.companyId && sessionToken
      ? { companyId: user.companyId, userId: user._id, sessionToken }
      : "skip"
  );
  const teams = useQuery(
    api.queries.teams.listActiveForAssignment,
    canAssign && proposal?.status === "accepted" && user?.companyId
      ? { companyId: user.companyId, userId: user._id, sessionToken }
      : "skip"
  );

  const latestFeedback = useQuery(
    api.queries.clientRequests.getLatestFeedbackForRequest,
    user?.role === "owner" && params.id && user && sessionToken
      ? {
          userId: user._id,
          sessionToken,
          clientRequestId: params.id as Id<"clientRequests">,
        }
      : "skip"
  );

  const [showDecline, setShowDecline] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [creatingProperty, setCreatingProperty] = useState(false);
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  const [generatingPortal, setGeneratingPortal] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();
  const [leadPipelineExpanded, setLeadPipelineExpanded] = useState(() =>
    loadLeadPipelineExpanded(user?._id)
  );

  const handleLeadPipelineExpandedChange = (expanded: boolean) => {
    setLeadPipelineExpanded(expanded);
    if (!user) return;
    try {
      localStorage.setItem(leadPipelineStorageKey(user._id), String(expanded));
    } catch {
      // Browser storage may be unavailable or full; keep the in-memory preference.
    }
  };

  // Lead pipeline state
  const [leadNotesVal, setLeadNotesVal] = useState("");
  const [leadNotesLoaded, setLeadNotesLoaded] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [followUpVal, setFollowUpVal] = useState("");
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [contactingLoading, setContactingLoading] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [savingLeadDetails, setSavingLeadDetails] = useState(false);
  const [creatingClientRelationship, setCreatingClientRelationship] = useState(false);
  const [showClientInvite, setShowClientInvite] = useState(false);
  const [sendingClientInvite, setSendingClientInvite] = useState(false);
  const [leadTypeVal, setLeadTypeVal] = useState("booking_request");
  const [businessNameVal, setBusinessNameVal] = useState("");
  const [businessContactTitleVal, setBusinessContactTitleVal] = useState("");
  const [businessWebsiteVal, setBusinessWebsiteVal] = useState("");
  const [estimatedValueVal, setEstimatedValueVal] = useState("");
  const [estimatedFrequencyVal, setEstimatedFrequencyVal] = useState("");
  const [estimatedFrequencyNotesVal, setEstimatedFrequencyNotesVal] = useState("");

  // Proposal state
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [creatingAgreement, setCreatingAgreement] = useState(false);
  const [selectedSourceWalkthroughId, setSelectedSourceWalkthroughId] = useState("");
  const [proposalExpanded, setProposalExpanded] = useState(false);
  const [savingProposal, setSavingProposal] = useState(false);
  const [proposalActionLoading, setProposalActionLoading] = useState<string | null>(null);
  const [editingProposal, setEditingProposal] = useState(false);
  const [proposalLoadedId, setProposalLoadedId] = useState<string | null>(null);
  const [savedProposalForm, setSavedProposalForm] = useState<ProposalForm>(EMPTY_PROPOSAL_FORM);
  const [proposalDiscardOpen, setProposalDiscardOpen] = useState(false);
  const [pendingProposalPreviewAt, setPendingProposalPreviewAt] = useState<number | null>(null);
  const [pendingProposalRevision, setPendingProposalRevision] = useState(false);
  const previousProposalStatus = useRef<string | null>(null);
  const [accountLoadedKey, setAccountLoadedKey] = useState<string | null>(null);
  const [proposalForm, setProposalForm] = useState<ProposalForm>(EMPTY_PROPOSAL_FORM);
  const [savedProposalAt, setSavedProposalAt] = useState<number>();
  const [pricingConfirmation, setPricingConfirmation] = useState<string>();
  const pendingPricingConfirmation = useRef<((confirmed: boolean) => void) | undefined>();
  useEffect(() => {
    setPricingConfirmation(undefined);
    return () => {
      pendingPricingConfirmation.current?.(false);
      pendingPricingConfirmation.current = undefined;
    };
  }, [params.id]);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountForm, setAccountForm] = useState({
    clientName: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    serviceAddress: "",
    contractAmount: "",
    serviceFrequency: "",
    startDate: "",
    renewalDate: "",
    assignedManagerId: "",
    assignedCleanerId: "",
    assignedTeamId: "",
    status: "active",
    notes: "",
  });

  // Sync lead notes / follow-up from server on first load
  useEffect(() => {
    if (request && !leadNotesLoaded) {
      setLeadNotesVal((request as any).leadNotes ?? "");
      setLeadTypeVal((request as any).leadType ?? "booking_request");
      setBusinessNameVal((request as any).businessName ?? "");
      setBusinessContactTitleVal((request as any).businessContactTitle ?? "");
      setBusinessWebsiteVal((request as any).businessWebsite ?? "");
      setEstimatedValueVal(
        (request as any).estimatedContractValueCents != null
          ? String((request as any).estimatedContractValueCents / 100)
          : ""
      );
      setEstimatedFrequencyVal((request as any).estimatedFrequency ?? "");
      setEstimatedFrequencyNotesVal((request as any).estimatedFrequencyNotes ?? "");
      if ((request as any).nextFollowUpAt) {
        const d = new Date((request as any).nextFollowUpAt);
        // Format as datetime-local value
        const pad = (n: number) => String(n).padStart(2, "0");
        setFollowUpVal(
          `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
        );
      }
      setLeadNotesLoaded(true);
    }
  }, [request, leadNotesLoaded]);

  useEffect(() => {
    if (proposal && proposal._id !== proposalLoadedId) {
      const initial = proposalFormFromRecord(proposal);
      setProposalForm(initial);
      setSavedProposalForm(initial);
      setSavedProposalAt(proposal.updatedAt);
      setEditingProposal(proposal.status === "draft");
      setProposalLoadedId(proposal._id);
    }
  }, [proposal, proposalLoadedId]);

  const proposalDirty = proposalFormIsDirty(proposalForm, savedProposalForm);
  useEffect(() => {
    if (!proposal || proposal._id !== proposalLoadedId || proposalDirty ||
        savedProposalAt === undefined || proposal.updatedAt <= savedProposalAt) return;
    const saved = proposalFormFromRecord(proposal);
    setProposalForm(saved);
    setSavedProposalForm(saved);
    setSavedProposalAt(proposal.updatedAt);
  }, [proposal, proposalLoadedId, proposalDirty, savedProposalAt]);
  useEffect(() => {
    if (pendingProposalPreviewAt !== null && proposal?.updatedAt >= pendingProposalPreviewAt) {
      setPendingProposalPreviewAt(null);
      if (!proposalDirty) {
        const saved = proposalFormFromRecord(proposal);
        setProposalForm(saved);
        setSavedProposalForm(saved);
        setSavedProposalAt(proposal.updatedAt);
        setEditingProposal(false);
      }
    }
  }, [pendingProposalPreviewAt, proposal?.updatedAt, proposalDirty]);
  useEffect(() => {
    if (pendingProposalRevision && proposal?.status === "draft") {
      setEditingProposal(true);
      setPendingProposalRevision(false);
    }
  }, [pendingProposalRevision, proposal?.status]);
  useEffect(() => {
    if (!proposalDirty || !proposal || proposal.status !== "draft") return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [proposalDirty, proposal]);

  useEffect(() => {
    const currentStatus = proposal?.status ?? null;
    const respondedWhileEditing =
      previousProposalStatus.current === "sent" &&
      (currentStatus === "accepted" || currentStatus === "declined") &&
      editingProposal;

    if (respondedWhileEditing) {
      setEditingProposal(false);
      setToast({ message: t("proposals.respondedWhileEditing"), type: "success" });
    }
    previousProposalStatus.current = currentStatus;
  }, [proposal?.status, editingProposal, t]);

  useEffect(() => {
    if (!request || !proposal || proposal.status !== "accepted") return;
    const key = commercialAccount?._id ?? `proposal:${proposal._id}`;
    if (accountLoadedKey === key) return;
    if (commercialAccount) {
      setAccountForm({
        clientName: commercialAccount.clientName ?? "",
        contactName: commercialAccount.contactName ?? "",
        contactEmail: commercialAccount.contactEmail ?? "",
        contactPhone: commercialAccount.contactPhone ?? "",
        serviceAddress: commercialAccount.serviceAddress ?? "",
        contractAmount:
          commercialAccount.contractAmountCents != null
            ? String(commercialAccount.contractAmountCents / 100)
            : "",
        serviceFrequency: commercialAccount.serviceFrequency ?? "",
        startDate: commercialAccount.startDate ?? "",
        renewalDate: commercialAccount.renewalDate ?? "",
        assignedManagerId: commercialAccount.assignedManagerId ?? "",
        assignedCleanerId: commercialAccount.assignedCleanerId ?? "",
        assignedTeamId: commercialAccount.assignedTeamId ?? "",
        status: commercialAccount.status ?? "active",
        notes: commercialAccount.notes ?? "",
      });
      setAccountLoadedKey(key);
      return;
    }
    setAccountForm((current) => ({
      ...current,
      clientName: proposal.businessName || proposal.clientName || (request as any).businessName || request.requesterName,
      contactName: proposal.clientName || request.requesterName,
      contactEmail: request.requesterEmail ?? "",
      contactPhone: request.requesterPhone ?? "",
      serviceAddress: proposal.propertyAddress || request.propertySnapshot?.address || "",
      contractAmount:
        proposal.monthlyPriceCents != null
          ? String(proposal.monthlyPriceCents / 100)
          : proposal.oneTimePriceCents != null
            ? String(proposal.oneTimePriceCents / 100)
            : (request as any).estimatedContractValueCents != null
              ? String((request as any).estimatedContractValueCents / 100)
              : "",
      serviceFrequency: proposal.serviceFrequency || (request as any).estimatedFrequency || "",
      startDate: request.requestedDate ?? "",
      notes: proposal.notes || (request as any).leadNotes || request.notes || "",
    }));
    setAccountLoadedKey(key);
  }, [proposal, commercialAccount, request, accountLoadedKey]);

  useEffect(() => {
    const revealAgreement = () => {
      if (window.location.hash === "#request-agreement") setProposalExpanded(true);
    };
    revealAgreement();
    window.addEventListener("hashchange", revealAgreement);
    return () => window.removeEventListener("hashchange", revealAgreement);
  }, []);

  useEffect(() => {
    if (proposalExpanded && window.location.hash === "#request-agreement") {
      requestAnimationFrame(() => document.getElementById("request-agreement")?.scrollIntoView({ block: "start" }));
    }
  }, [proposalExpanded, proposal?.status]);

  if (
    request === undefined ||
    proposal === undefined ||
    commercialEligibility === undefined ||
    (proposal && commercialAccount === undefined)
  ) return <PageLoader />;
  if (request === null) {
    return (
      <div className="text-center py-12 text-gray-500">{t("requests.requestNotFound")}</div>
    );
  }

  const canAct = request.status === "new" || request.status === "accepted" || request.status === "contacted";
  const isJobRequest = (request as any).requestContext === "existing_client_service_request";
  const canMarkContacted = request.status === "new";
  const canArchive = request.status !== "archived";
  const canStartProposal = request.status !== "archived";
  const assessmentSourceId = eligibleProposalWalkthroughs.length === 1
    ? eligibleProposalWalkthroughs[0]._id
    : eligibleProposalWalkthroughs.find((item: any) => item._id === selectedSourceWalkthroughId)?._id;
  const clientPortalRecipientEmail = ((request as any).clientRelationship
    ? (request as any).clientRelationship.email : request.requesterEmail)?.trim().toLowerCase();
  const handleMarkContacted = async () => {
    setContactingLoading(true);
    try {
      await updateStatus({
        requestId: request._id,
        userId: user!._id,
        sessionToken,
        status: "contacted",
      });
      setToast({ message: t("requests.markedAsContacted"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err), type: "error" });
    } finally {
      setContactingLoading(false);
    }
  };

  const handleArchive = async () => {
    setArchiving(true);
    try {
      await archiveRequest({
        requestId: request._id,
        userId: user!._id,
        sessionToken,
      });
      setToast({ message: t("requests.requestArchived"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err), type: "error" });
    } finally {
      setArchiving(false);
    }
  };

  const handleConvert = () => {
    const notesParts: string[] = ["Client Request:"];
    if (request.requesterName) notesParts.push(`Name: ${request.requesterName}`);
    if (request.requesterEmail) notesParts.push(`Email: ${request.requesterEmail}`);
    if (request.timeWindow) notesParts.push(`Time window: ${request.timeWindow}`);
    if (request.notes) notesParts.push(`---\n${request.notes}`);

    const prefill: Record<string, string> = {
      requestId: request._id,
      scheduledDate: request.requestedDate || "",
      address: request.propertySnapshot?.address || "",
      propertyName: request.propertySnapshot?.name || "",
      notes: notesParts.join("\n"),
    };
    if (proposal?.status === "accepted") prefill.proposalId = proposal._id;
    if (request.propertyId) {
      prefill.propertyId = request.propertyId;
    }
    sessionStorage.setItem("clientRequestPrefill", JSON.stringify(prefill));
    setLocation(`/jobs/new?requestId=${encodeURIComponent(request._id)}`);
  };

  const handleCreateProperty = async () => {
    setCreatingProperty(true);
    try {
      const result = await createProperty({ requestId: request._id, userId: user!._id, sessionToken });
      setToast({
        message: result.created
          ? t("requests.propertyCreatedAndLinked")
          : t("requests.propertyAlreadyLinked"),
        type: "success",
      });
    } catch (err: any) {
      const message = err.message?.includes("Classify this request")
        ? t("requests.propertyClassificationRequired")
        : err.message?.includes("property address is required")
          ? t("requests.propertyAddressRequired")
          : err.message?.includes("Owner or manager session required")
            ? t("requests.propertyPermissionRequired")
            : err.message?.includes("Client relationship must belong")
              ? t("requests.propertyClientRelationshipInvalid")
              : displayError(err, t("requests.propertyCreationFailed"));
      setToast({
        message,
        type: "error",
      });
    } finally {
      setCreatingProperty(false);
    }
  };

  const handleGeneratePortalLink = async () => {
    setGeneratingPortal(true);
    try {
      const result = await generatePortalLink({
        userId: user!._id,
        sessionToken,
        clientRequestId: request._id,
      });
      const h = window.location.hostname;
      const base =
        h === "localhost" || h === "127.0.0.1"
          ? `${window.location.protocol}//${window.location.host}`
          : "https://scrubscrubscrub.com";
      setPortalUrl(`${base}/c/${result.token}`);
    } catch (err: any) {
      setToast({
        message: displayError(err),
        type: "error",
      });
    } finally {
      setGeneratingPortal(false);
    }
  };

  const handleCopyPortalUrl = () => {
    if (!portalUrl) return;
    navigator.clipboard.writeText(portalUrl).then(() => {
      setCopiedPortal(true);
      setTimeout(() => setCopiedPortal(false), 2000);
    });
  };

  const centsFromPrice = (value: string) => {
    if (!value.trim()) return undefined;
    const cents = Math.round(Number(value) * 100);
    if (!Number.isFinite(cents) || cents < 0) {
      throw new Error(t("proposals.invalidPrice"));
    }
    return cents;
  };

  const formatPrice = (cents?: number) =>
    cents == null
      ? t("proposals.priceNotSet")
      : new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: "USD",
        }).format(cents / 100);

  const formatProposalAmount = (monthlyPriceCents?: number, oneTimePriceCents?: number) => {
    const parts: string[] = [];
    if (monthlyPriceCents != null) {
      parts.push(`${formatPrice(monthlyPriceCents)} ${t("proposals.perMonth")}`);
    }
    if (oneTimePriceCents != null) {
      parts.push(`${formatPrice(oneTimePriceCents)} ${t("proposals.oneTime")}`);
    }
    return parts.length ? parts.join(" + ") : t("proposals.priceNotSet");
  };

  const formatDate = (date?: string) =>
    date ? new Date(`${date}T00:00:00`).toLocaleDateString() : t("common.unassigned");

  const formatTimestamp = (timestamp?: number) =>
    timestamp ? new Date(timestamp).toLocaleString() : t("common.unassigned");

  const openProposalSection = () => {
    setProposalExpanded(true);
    requestAnimationFrame(() => document.getElementById("request-proposal")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const openAgreementSection = () => {
    setProposalExpanded(true);
    window.location.hash = "request-agreement";
    requestAnimationFrame(() => document.getElementById("request-agreement")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const handleCreateAgreement = async () => {
    if (!proposal || proposal.status !== "accepted" || creatingAgreement) return;
    setCreatingAgreement(true);
    try {
      await createAgreement({ userId: user!._id, sessionToken, proposalId: proposal._id });
      openAgreementSection();
      setToast({ message: t("serviceAgreements.created"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err, t("serviceAgreements.actionFailed")), type: "error" });
    } finally {
      setCreatingAgreement(false);
    }
  };

  const handleCreateProposal = async (sourceWalkthroughId?: Id<"walkthroughs">) => {
    if (proposal) { openProposalSection(); return; }
    if (!canStartProposal || creatingProposal) return;
    setCreatingProposal(true);
    try {
      await createProposal({ userId: user!._id, sessionToken, clientRequestId: request._id, sourceWalkthroughId });
      setToast({ message: t("proposals.created"), type: "success" });
      openProposalSection();
    } catch (err: any) {
      setToast({ message: displayError(err, t("proposals.createFailed")), type: "error" });
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleCreateClientRelationship = async () => {
    setCreatingClientRelationship(true);
    try {
      await createClientRelationshipFromLead({
        sessionToken,
        userId: user!._id,
        clientRequestId: request._id,
      });
      setToast({ message: "Client relationship created", type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err), type: "error" });
    } finally {
      setCreatingClientRelationship(false);
    }
  };

  const handleInviteClient = async () => {
    if (sendingClientInvite) return;
    if (!clientPortalRecipientEmail) {
      setToast({ message: t("requests.clientPortal.missingEmail"), type: "error" });
      return;
    }
    setSendingClientInvite(true);
    try {
      const result = await inviteClientFromRequest({
        userId: user!._id,
        sessionToken,
        requestId: request._id,
        expectedEmail: clientPortalRecipientEmail,
        locale: i18n.language?.startsWith("es") ? "es" : "en",
      });
      if (result.status === "active") {
        setToast({ message: t("requests.clientPortal.existingAccount"), type: "success" });
      } else if (result.emailSent) {
        setToast({ message: t("requests.clientPortal.invitationSent"), type: "success" });
      } else {
        setToast({ message: t("requests.clientPortal.invitationNotQueued"), type: "success" });
      }
      setShowClientInvite(false);
    } catch (err: any) {
      const message = err.message?.includes("Client invitation details changed") || err.message?.includes("Client invitation email does not match")
        ? t("requests.clientPortal.reviewContact") : err.message?.includes("Invalid email")
        ? t("requests.clientPortal.invalidEmail")
        : err.message?.includes("email")
          ? t("requests.clientPortal.missingEmail")
          : err.message?.includes("Owner or manager")
            ? t("requests.clientPortal.permissionDenied")
            : t("requests.clientPortal.invitationFailed");
      setToast({ message, type: "error" });
    } finally {
      setSendingClientInvite(false);
    }
  };

  const formatPricingBases = (oneTime?: number, monthly?: number) => t("proposals.pricingSource.baseSummary", {
    oneTime: oneTime == null ? t("common.unassigned") : formatPrice(oneTime),
    monthly: monthly == null ? t("common.unassigned") : formatPrice(monthly),
  });

  const confirmManualPricing = (description: string) => new Promise<boolean>(resolve => {
    if (pendingPricingConfirmation.current) return resolve(false);
    pendingPricingConfirmation.current = resolve;
    setPricingConfirmation(description);
  });

  const finishPricingConfirmation = (confirmed: boolean) => {
    pendingPricingConfirmation.current?.(confirmed);
    pendingPricingConfirmation.current = undefined;
    setPricingConfirmation(undefined);
  };

  const editProposalAddOn = async (edit: (args: {
    expectedProposalRevision: number;
    confirmedEstimateRevisionId?: Id<"smartEstimateRevisions">;
  }) => Promise<unknown>, editedAt?: number) => {
    if (proposalDirty) throw new Error(t("smartEstimates.saveProposalFirst"));
    const { appliedEstimateRevisionId, updatedAt } = proposal;
    if (editedAt !== undefined && editedAt !== updatedAt) throw new Error(t("proposals.pricingSource.changed"));
    if (appliedEstimateRevisionId && !await confirmManualPricing(t("proposals.pricingSource.confirmAddOn", {
      oneTime: formatPrice(proposal.calculatedTotals?.addOnOneTimeTotalCents ?? 0),
      monthly: formatPrice(proposal.calculatedTotals?.addOnMonthlyTotalCents ?? 0),
    }))) return false;
    try {
      await edit({ expectedProposalRevision: updatedAt, confirmedEstimateRevisionId: appliedEstimateRevisionId });
      return true;
    } catch (error) {
      throw new Error(displayError(error, t("proposals.actionFailed")));
    }
  };

  const handleSaveProposal = async () => {
    if (!proposal) return;
    setSavingProposal(true);
    try {
      const monthly = centsFromPrice(proposalForm.monthlyPrice);
      const oneTime = centsFromPrice(proposalForm.oneTimePrice);
      const pricingChanged = monthly !== centsFromPrice(savedProposalForm.monthlyPrice) ||
        oneTime !== centsFromPrice(savedProposalForm.oneTimePrice) ||
        proposalForm.serviceFrequency !== savedProposalForm.serviceFrequency ||
        proposalForm.serviceFrequencyNotes.trim() !== savedProposalForm.serviceFrequencyNotes.trim();
      const confirmedEstimateRevisionId = pricingChanged ? proposal.appliedEstimateRevisionId : undefined;
      if (confirmedEstimateRevisionId && !await confirmManualPricing(t("proposals.pricingSource.confirmBase", {
        existing: formatPricingBases(proposal.oneTimePriceCents, proposal.monthlyPriceCents),
        next: formatPricingBases(oneTime, monthly),
      }))) return;
      const updatedAt = await updateProposalMut({
        sessionToken,
        userId: user!._id,
        proposalId: proposal._id,
        expectedProposalRevision: savedProposalAt,
        confirmedEstimateRevisionId,
        title: proposalForm.title,
        clientName: proposalForm.clientName,
        businessName: proposalForm.businessName || undefined,
        propertyAddress: proposalForm.propertyAddress || undefined,
        serviceFrequency: (proposalForm.serviceFrequency || undefined) as any,
        serviceFrequencyNotes: proposalForm.serviceFrequencyNotes || undefined,
        scopeOfWork: proposalForm.scopeOfWork || undefined,
        monthlyPriceCents: centsFromPrice(proposalForm.monthlyPrice),
        oneTimePriceCents: centsFromPrice(proposalForm.oneTimePrice),
        notes: proposalForm.notes || undefined,
        presentation: proposal.brandedAuthoringEnabled ? {
          locale: proposalForm.documentLocale === "es" ? "es" : "en",
          exclusions: proposalForm.exclusions || undefined,
          terms: proposalForm.terms || undefined,
          validThrough: proposalForm.validThrough || undefined,
        } : undefined,
      });
      setSavedProposalForm(proposalForm);
      setSavedProposalAt(updatedAt);
      setPendingProposalPreviewAt(typeof updatedAt === "number" ? updatedAt : (proposal.updatedAt ?? 0) + 1);
      setToast({ message: t("proposals.saved"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err, t("proposals.saveFailed")), type: "error" });
    } finally {
      setSavingProposal(false);
    }
  };

  const requestProposalReview = () => {
    if (proposalDirty) { setProposalDiscardOpen(true); return; }
    setEditingProposal(false);
  };

  const handleReturnToDraft = async () => {
    setProposalActionLoading("draft");
    try {
      await returnProposalToDraft({ userId: user!._id, sessionToken, proposalId: proposal._id });
      setPendingProposalRevision(true);
      setToast({ message: t("proposals.addOns.returnedToDraft"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err), type: "error" });
    } finally { setProposalActionLoading(null); }
  };

  const handleProposalAction = async (action: "sent" | "accepted" | "declined") => {
    if (!proposal) return;
    setProposalActionLoading(action);
    try {
      if (action === "sent") {
        await markProposalSent({ userId: user!._id, sessionToken, proposalId: proposal._id });
      } else if (action === "accepted") {
        await markProposalAccepted({ userId: user!._id, sessionToken, proposalId: proposal._id });
      } else {
        await markProposalDeclined({ userId: user!._id, sessionToken, proposalId: proposal._id });
      }
      setToast({ message: t(`proposals.${action}Success`), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err, t("proposals.actionFailed")), type: "error" });
    } finally {
      setProposalActionLoading(null);
    }
  };

  const handleSendProposalEmail = async () => {
    if (!proposal?.emailReview?.canSend) return;
    setProposalActionLoading("email");
    try {
      await sendProposalEmail({ userId: user!._id, sessionToken, proposalId: proposal._id,
        expectedRecipientEmail: proposal.emailReview.email, expectedProposalRevision: proposal.updatedAt });
      setToast({
        message:
          proposal.status === "sent"
            ? t("proposals.resentSuccess")
            : t("proposals.sendSuccess"),
        type: "success",
      });
    } catch (err: any) {
      setToast({
        message: displayError(err, t("proposals.sendFailed")),
        type: "error",
      });
    } finally {
      setProposalActionLoading(null);
    }
  };

  const handleSaveCommercialAccount = async () => {
    if (!proposal) return;
    setSavingAccount(true);
    try {
      const payload = {
        userId: user!._id,
        clientRelationshipId: ((request as any).clientRelationshipId || undefined) as any,
        clientName: accountForm.clientName,
        contactName: accountForm.contactName || undefined,
        contactEmail: accountForm.contactEmail || undefined,
        contactPhone: accountForm.contactPhone || undefined,
        serviceAddress: accountForm.serviceAddress || undefined,
        contractAmountCents: centsFromPrice(accountForm.contractAmount),
        serviceFrequency: (accountForm.serviceFrequency || undefined) as any,
        startDate: accountForm.startDate || undefined,
        renewalDate: accountForm.renewalDate || undefined,
        assignedManagerId: (accountForm.assignedManagerId || undefined) as any,
        assignedCleanerId: (accountForm.assignedCleanerId || undefined) as any,
        assignedTeamId: (accountForm.assignedTeamId || undefined) as any,
        status: accountForm.status as any,
        notes: accountForm.notes || undefined,
      };
      if (commercialAccount) {
        await updateCommercialAccount({
          sessionToken,
          ...payload,
          accountId: commercialAccount._id,
        });
      } else {
        await createCommercialAccount({
          sessionToken,
          ...payload,
          clientRequestId: request._id,
          sourceLeadId: request._id,
          sourceProposalId: proposal._id,
        });
      }
      setShowAccountForm(false);
      setToast({
        message: commercialAccount
          ? t("commercialAccounts.updated")
          : t("commercialAccounts.created"),
        type: "success",
      });
    } catch (err: any) {
      const message = err.message?.includes("Classify the request or linked property")
        ? t("commercialConversion.classificationRequiredError")
        : err.message?.includes("classified as commercial")
          ? t("commercialConversion.notCommercialError")
          : displayError(err, t("commercialAccounts.saveFailed"));
      setToast({ message, type: "error" });
    } finally {
      setSavingAccount(false);
    }
  };

  const handleDecline = async () => {
    setDeclining(true);
    try {
      await updateStatus({
        requestId: request._id,
        userId: user!._id,
        sessionToken,
        status: "declined",
      });
      setShowDecline(false);
      setToast({ message: t("requests.requestDeclined"), type: "success" });
    } catch (err: any) {
      setToast({ message: displayError(err), type: "error" });
    } finally {
      setDeclining(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={request.requesterName}
        description={t("guidance.owner.requestDetail")}
        back={{ href: "/requests", label: t("navigation.backToRequests") }}
        action={
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {quickEstimateAllowed && canStartProposal && <button type="button" className="btn-secondary min-h-11"
              onClick={() => setEstimateEntry({ requestId: request._id })}>
              {t("quickEstimate.openEstimate")}
            </button>}
            {(proposal || canStartProposal) && <RequestProposalAction exists={Boolean(proposal)} creating={creatingProposal}
              onClick={() => void handleCreateProposal()} />}
            {!isJobRequest && canMarkContacted && (
              <button
                onClick={handleMarkContacted}
                disabled={contactingLoading}
                className="btn-secondary flex w-full items-center justify-center gap-2 sm:w-auto"
              >
                <PhoneOutgoing className="w-4 h-4" /> {contactingLoading ? t("requests.contacting") : t("requests.markContacted")}
              </button>
            )}
            {!isJobRequest && canAct && (
              <>
                <button
                  onClick={handleConvert}
                  className="btn-secondary flex w-full items-center justify-center gap-2 sm:w-auto"
                >
                  <Briefcase className="w-4 h-4" /> {t("requests.convertToJob")}
                </button>
                <button
                  onClick={() => setShowDecline(true)}
                  className="btn-danger flex w-full items-center justify-center gap-2 sm:w-auto"
                >
                  <XCircle className="w-4 h-4" /> {t("requests.decline")}
                </button>
              </>
            )}
            {canArchive && (
              <button
                onClick={handleArchive}
                disabled={archiving}
                className="btn-secondary flex w-full items-center justify-center gap-2 text-gray-500 sm:w-auto"
              >
                <Archive className="w-4 h-4" /> {archiving ? t("requests.archiving") : t("requests.archive")}
              </button>
            )}
          </div>
        }
      />

      {!isJobRequest && request.source === "authenticated_client" && <ServicePricingPanel requestId={request._id} commercial={Boolean(request.commercialAccountId)} />}
      {!isJobRequest && <RequestScheduleConfirmation request={request} />}

      {(request as any).pipeline && (
        <section className="card mb-4 border-l-4 border-l-primary-500" aria-labelledby="request-pipeline-summary">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p id="request-pipeline-summary" className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t("pipeline.currentPosition")}</p>
              <p className="mt-1 text-lg font-semibold text-gray-900">{t(`pipeline.stages.${(request as any).pipeline.stage}`)}</p>
              <p className="mt-1 text-sm text-gray-600">{t(isOptionalAgreementSetupAction((request as any).pipeline.nextAction.key) ? "pipeline.optionalAction" : "pipeline.nextAction")}: {t(`pipeline.actions.${(request as any).pipeline.nextAction.key}`)}</p>
            </div>
            {(request as any).pipeline.attention !== "none" && (request as any).pipeline.attention !== "active" && (
              <span className="inline-flex self-start items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
                <AlertCircle className="h-3.5 w-3.5" /> {t(`pipeline.attention.${(request as any).pipeline.attention}`)}
              </span>
            )}
          </div>
          {proposal?.status === "accepted" && ["#request-agreement", "#request-client-portal"].includes((request as any).pipeline.nextAction.hrefSuffix) && (
            <button type="button" onClick={(request as any).pipeline.nextAction.key === "create_agreement" ? handleCreateAgreement :
              (request as any).pipeline.nextAction.hrefSuffix === "#request-client-portal"
                ? () => document.getElementById("request-client-portal")?.scrollIntoView({ behavior: "smooth", block: "start" })
                : openAgreementSection}
              disabled={creatingAgreement} className={`${isOptionalAgreementSetupAction((request as any).pipeline.nextAction.key) ? "btn-secondary" : "btn-primary"} mt-3 max-w-full whitespace-normal text-sm`}>
              {creatingAgreement ? t("common.saving") : t(`pipeline.actions.${(request as any).pipeline.nextAction.key === "await_client_acknowledgment" ? "review_agreement" : (request as any).pipeline.nextAction.key}`)}
            </button>
          )}
          <div className="mt-3 flex flex-wrap gap-2" aria-label={t("pipeline.linkedRecords")}>
            {Object.entries((request as any).pipeline.linked).filter(([, value]) => value && value !== "not_invited").map(([key]) => (
              <span key={key} className="rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-700">{t(`pipeline.links.${key}`)}</span>
            ))}
          </div>
        </section>
      )}

      {/* Info card */}
      <div id="request-contact" className="card scroll-mt-24 space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusBadge status={request.status} />
          {(request as any).source === "authenticated_client" && <span className="badge bg-primary-50 text-primary-800">{t("requests.authenticatedClientSource")}</span>}
          <span className="text-xs text-gray-400">
            {t("requests.submitted")} {new Date(request.createdAt).toLocaleString()}
          </span>
          {(request as any).contactedAt && (
            <span className="text-xs text-gray-400">
              {t("requests.contacted")} {new Date((request as any).contactedAt).toLocaleString()}
            </span>
          )}
          {(request as any).archivedAt && (
            <span className="text-xs text-gray-400">
              {t("requests.archived")} {new Date((request as any).archivedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="flex min-w-0 items-center gap-2 text-gray-600">
            <User className="h-4 w-4 shrink-0 text-gray-400" />
            <span className="min-w-0 break-words">{request.requesterName}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2 text-gray-600">
            <Mail className="h-4 w-4 shrink-0 text-gray-400" />
            <a
              href={`mailto:${request.requesterEmail}`}
              className="min-w-0 break-all text-primary-600 hover:underline"
            >
              {request.requesterEmail}
            </a>
          </div>
          {request.requesterPhone && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <Phone className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{request.requesterPhone}</span>
            </div>
          )}
          {request.propertySnapshot?.address && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <MapPin className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{request.propertySnapshot.address}</span>
            </div>
          )}
          {request.propertySnapshot?.name && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <FileText className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{request.propertySnapshot.name}</span>
            </div>
          )}
          {request.requestedDate && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <Calendar className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{request.requestedDate}</span>
            </div>
          )}
          {request.timeWindow && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <Clock className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{request.timeWindow}</span>
            </div>
          )}
          {(request as any).requestedService && (
            <div className="flex min-w-0 items-center gap-2 text-gray-600">
              <Sparkles className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 break-words">{(request as any).requestedService}</span>
            </div>
          )}
        </div>

        {((request as any).requestedAddOnSnapshots?.length ?? 0) > 0 && (
          <div className="border-t pt-3">
            <p className="mb-2 text-sm font-medium text-gray-700">{t("publicSite.addOns.requestedTitle")}</p>
            <div className="space-y-2">
              {(request as any).requestedAddOnSnapshots.map((addOn: any) => (
                <div key={addOn.sourceCompanyAddOnId} className="flex flex-col justify-between gap-1 rounded-lg bg-gray-50 p-3 text-sm sm:flex-row sm:items-center">
                  <span className="min-w-0 break-words font-medium text-gray-900">{addOn.name}</span>
                  <span className="min-w-0 break-words text-gray-600">
                    {addOn.pricingMethod === "starting_at" ? `${t("addOns.methods.starting_at")} ` : ""}
                    {formatPrice(addOn.priceCents)}
                    {addOn.pricingMethod === "per_unit" ? ` × ${addOn.quantity} ${addOn.unitLabel}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {request.notes && (
          <div className="border-t pt-3">
            <p className="text-sm font-medium text-gray-700 mb-1">{t("common.notes")}</p>
            <p className="break-words text-sm text-gray-600">{request.notes}</p>
          </div>
        )}

        {/* Property link section */}
        <div className="border-t pt-3">
          {request.propertyId ? (
            <p className="flex items-center gap-2 text-sm text-primary-700">
              <Check className="w-4 h-4" /> {t("requests.propertyLinked")}
            </p>
          ) : canAct && request.propertySnapshot?.address ? (
            <div className="space-y-2">
              <button
                onClick={handleCreateProperty}
                disabled={creatingProperty}
                className="btn-secondary flex w-full items-center justify-center gap-2 text-sm sm:w-auto"
              >
                <Building2 className="h-4 w-4 shrink-0" />
                {creatingProperty ? t("requests.creating") : t("requests.createProperty")}
              </button>
              {!(["residential", "commercial", "str_airbnb"] as const).includes((request as any).leadType) && (
                <button
                  type="button"
                  onClick={() => document.getElementById("request-lead-classification")?.scrollIntoView({ behavior: "smooth" })}
                  className="block break-words text-left text-xs font-medium text-amber-700 hover:text-amber-800"
                >
                  {t("requests.propertyClassificationRequired")}
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <CollapsibleSection
        title={t("walkthroughs.title")}
        subtitle={t("guidance.owner.walkthrough")}
        defaultExpanded
        className="mt-4 scroll-mt-24"
        contentClassName="-m-4 mt-0"
      >
        <div id="request-walkthrough"><WalkthroughCard
          key={request._id}
          clientRequestId={request._id}
          allowCreate={canArchive}
          proposalExists={Boolean(proposal)}
          proposalActionLoading={creatingProposal}
          onProposalNextAction={!proposal && canStartProposal && !showAssessmentPicker &&
            eligibleProposalWalkthroughs.length === 1 ? handleCreateProposal : undefined}
          onBuildEstimate={estimateAccess?.sales ? walkthroughId => setEstimateEntry({ requestId: request._id, walkthroughId }) : undefined}
          onToast={(message, type) => {
            setToast({ message, type });
          }}
        />
        {!proposal && canStartProposal && estimateAccess?.sales && leadWalkthroughs?.length === 0 && <button type="button" className="btn-secondary m-4" onClick={() => setEstimateEntry({ requestId: request._id })}>
          {t("smartEstimates.build")}
        </button>}
        </div>
      </CollapsibleSection>

      {estimateAccess?.sales && estimateAuth && estimateEntry?.requestId === request._id && <SmartEstimateBuilder
        key={request._id} auth={estimateAuth} clientRequestId={request._id} walkthroughId={estimateEntry.walkthroughId}
        proposalDirty={proposalDirty} onClose={() => setEstimateEntry(undefined)}
        onReviewAddOns={() => { setEstimateEntry(undefined); openProposalSection(); setEditingProposal(true); }}
        onApplied={updatedAt => { setEstimateEntry(undefined); openProposalSection(); setPendingProposalPreviewAt(updatedAt); }}
      />}

      {/* Proposal */}
      <CollapsibleSection
        title={t("proposals.title")}
        subtitle={t("guidance.owner.proposal")}
        icon={<FileText className="h-4 w-4" />}
        badge={proposal ? <>
          <span className="badge bg-primary-50 text-primary-700 capitalize">{t(`proposals.statuses.${proposal.status}`)}</span>
          {proposal.status === "accepted" && serviceAgreement !== undefined && (
            <ServiceAgreementStatusBadge agreement={serviceAgreement} />
          )}
        </> : undefined}
        className="mt-4 scroll-mt-24"
        expanded={proposalExpanded}
        onExpandedChange={setProposalExpanded}
      >

        <div id="request-proposal" className="scroll-mt-24" />
        {proposal?.status === "draft" && <div role="tablist" aria-label={t("proposals.v2.modeLabel")} className="mb-4 flex w-full gap-1 rounded-lg bg-gray-100 p-1 sm:w-fit">
          <button type="button" role="tab" aria-selected={editingProposal} onClick={() => setEditingProposal(true)} className={`min-w-0 flex-1 rounded-md px-4 py-2 text-sm font-medium sm:flex-none ${editingProposal ? "bg-white text-primary-700 shadow-sm" : "text-gray-600"}`}>{t("proposals.v2.editTab")}</button>
          <button type="button" role="tab" aria-selected={!editingProposal} onClick={requestProposalReview} className={`min-w-0 flex-1 rounded-md px-4 py-2 text-sm font-medium sm:flex-none ${!editingProposal ? "bg-white text-primary-700 shadow-sm" : "text-gray-600"}`}>{t("proposals.v2.reviewTab")}</button>
        </div>}

        {!proposal ? (
          <div className="space-y-3">
            <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">
              {t(canStartProposal ? "proposals.directHelp" : "proposals.archivedCreateBlocked")}
            </p>
            {canStartProposal && <RequestProposalAction exists={false} creating={creatingProposal} secondary
              onClick={() => void handleCreateProposal()} />}
            {canStartProposal && showAssessmentPicker && <div className="space-y-3">
              {eligibleProposalWalkthroughs.length > 1 && (
                <label className="block text-sm font-medium text-gray-700">
                  {t("proposals.sourceWalkthrough")}
                  <select className="input-field mt-1" value={selectedSourceWalkthroughId} onChange={(event) => setSelectedSourceWalkthroughId(event.target.value)}>
                    <option value="">{t("common.select")}</option>
                    {eligibleProposalWalkthroughs.map((item: any) => (
                      <option key={item._id} value={item._id}>{item.title} — {new Date(item.completedAt ?? item.updatedAt).toLocaleString()}</option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" onClick={() => { if (assessmentSourceId) void handleCreateProposal(assessmentSourceId); }}
                disabled={creatingProposal || !assessmentSourceId}
                className="btn-secondary flex min-h-11 w-full items-center justify-center gap-2 text-sm sm:w-auto">
                <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
                {creatingProposal ? t("requests.creating") : t("proposals.createFromWalkthrough")}
              </button>
            </div>}
          </div>
        ) : editingProposal && proposal.status === "draft" ? (
          <ProposalEditor proposal={proposal} form={proposalForm}
            onOpenEstimate={estimateAccess?.sales && !proposal.pendingDeliveryAttemptId
              ? () => setEstimateEntry({ requestId: request._id, walkthroughId: proposal.sourceWalkthroughId }) : undefined}
            onChange={(field, value) => setProposalForm((previous) => ({ ...previous, [field]: value }))}
            sourceAssessment={proposal.sourceAssessment} dirty={proposalDirty}
            saving={savingProposal || pendingProposalPreviewAt !== null} revision={proposal.hasPriorIssue}
            onSave={handleSaveProposal} onCancel={requestProposalReview}
            onAddCatalog={(companyAddOnId) => editProposalAddOn(check => addCatalogAddOnLine({ userId: user!._id, sessionToken, proposalId: proposal._id, companyAddOnId, billingCadence: "one_time", ...check }))}
            onAddCustom={(name, unitPriceCents) => editProposalAddOn(check => addCustomAddOnLine({ userId: user!._id, sessionToken, proposalId: proposal._id, name, pricingMethod: "flat", unitPriceCents, billingCadence: "one_time", ...check }))}
            onUpdateLine={(lineItemId, values, editedAt) => editProposalAddOn(check => updateAddOnLine({ userId: user!._id, sessionToken, proposalId: proposal._id, lineItemId, ...values, ...check }), editedAt)}
            onRemoveLine={(lineItemId) => editProposalAddOn(check => removeAddOnLine({ userId: user!._id, sessionToken, proposalId: proposal._id, lineItemId, ...check }))}
            onFeedback={(message, type) => setToast({ message, type })} />
        ) : (
          <div className="space-y-3">
            <div className="min-w-0 space-y-4">
              <div className="rounded-lg border border-primary-100 bg-primary-50 p-4">
                <h4 className="font-semibold text-gray-900">{t("proposals.v2.reviewHeading")}</h4>
                <p className="mt-1 text-sm text-gray-700">{t(proposal.canonicalPreview?.source === "saved_draft" ? "proposals.v2.savedPreviewHelp" : proposal.canonicalPreview?.source === "issued_snapshot" ? "proposals.v2.issuedPreviewHelp" : "proposals.v2.legacyPreviewHelp")}</p>
                {proposal.status === "draft" && proposal.presentation && !proposal.brandedAuthoringEnabled && !proposal.pendingDeliveryAttemptId && (
                  <p className="mt-2 text-sm font-medium text-amber-800">{t("proposals.branded.authoringRequired")}</p>
                )}
                {proposal.sourceAssessment && <p className="mt-2 break-words text-xs text-gray-600">{t("proposals.v2.sourceContext", { title: proposal.sourceAssessment.title, date: proposal.sourceAssessment.completedAt ? new Date(proposal.sourceAssessment.completedAt).toLocaleDateString() : t("proposals.v2.completedAssessment") })}</p>}
                {proposal.canonicalPreview?.issueNumber != null && <p className="mt-2 text-xs font-medium text-gray-700">{t("proposals.v2.issueNumber", { number: proposal.canonicalPreview.issueNumber })}</p>}
                {proposal.hasPriorIssue && proposal.status === "draft" && <p className="mt-2 text-sm text-gray-700">{t("proposals.v2.revisionNote")}</p>}
                {proposal.status === "accepted" && proposal.acceptedAt && <p className="mt-2 text-sm text-green-800">{t("proposals.v2.acceptedAt", { date: formatTimestamp(proposal.acceptedAt) })}</p>}
                {proposal.status === "declined" && proposal.declinedAt && <p className="mt-2 text-sm text-red-800">{t("proposals.v2.declinedAt", { date: formatTimestamp(proposal.declinedAt) })}</p>}
              </div>
              <ProposalReviewItems proposal={proposal} onEdit={() => setEditingProposal(true)} />
              {proposal.canonicalPreview?.content && <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 sm:p-5"><ProposalContentView content={proposal.canonicalPreview.content}
                issueNumber={proposal.canonicalPreview.issueNumber ?? undefined} legacyBaseOnly={proposal.canonicalPreview.source === "legacy_current"} /></div>}
              {proposal.latestDeliveryAttempt?.result === "unknown" && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t("proposals.deliveryUnknown")}</p>}
              {proposal.latestDeliveryAttempt?.result === "failed" && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t("proposals.deliveryFailed")}</p>}
              {proposal.latestDeliveryAttempt?.result === "pending" && <p role="status" className="text-sm text-gray-600">{t("proposals.deliveryReview.pending")}</p>}
              {proposal.latestDeliveryAttempt?.result === "provider_accepted" && <p role="status" className="text-sm text-gray-600">{t("proposals.deliveryReview.providerAccepted", { email: proposal.latestDeliveryAttempt.recipientEmail })}</p>}
              {proposal.latestDeliveryAttempt?.channel === "owner_reported_outside_send" && <p className="text-xs text-gray-600">{t("proposals.outsideSendRecorded")}</p>}
              {proposal.responseSource === "owner_reported" && <p className="text-xs text-gray-600">{t("proposals.outsideResponseRecorded")}</p>}
            </div>
            {["accepted", "declined"].includes(proposal.status) && proposal.proposalResponseNote && (
              <div className={`rounded-md border p-3 ${proposal.status === "declined" ? "border-red-200 bg-red-50" : "border-green-200 bg-green-50"}`}>
                <p className={`text-xs font-semibold uppercase ${proposal.status === "declined" ? "text-red-800" : "text-green-800"}`}>
                  {t("proposals.clientResponse")}
                </p>
                <p className={`mt-1 text-xs ${proposal.status === "declined" ? "text-red-700" : "text-green-700"}`}>
                  {t("proposals.clientResponseHelper")}
                </p>
                <p className={`mt-2 whitespace-pre-wrap text-sm ${proposal.status === "declined" ? "text-red-900" : "text-green-900"}`}>
                  {proposal.proposalResponseNote}
                </p>
              </div>
            )}
            {proposal.status === "accepted" && (
              <div id="request-agreement" className="scroll-mt-24 space-y-3">
                <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm font-medium text-green-800 flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  {t("proposals.acceptedBanner")}
                </div>
                <p className="text-sm text-gray-500">
                  {t("guidance.owner.serviceAgreement")}
                </p>
                <ServiceAgreementCard
                  proposalId={proposal._id}
                  canCreate
                  onInviteClient={canManageClients ? () => setShowClientInvite(true) : undefined}
                  accessManagementHref={canManageClients && (request as any).clientRelationship ? `/clients/${(request as any).clientRelationship._id}` : undefined}
                  source={{
                    title: `${proposal.businessName || proposal.clientName} ${t("serviceAgreements.title")}`,
                    clientName:
                      proposal.businessName ||
                      (request as any).clientRelationship?.businessName ||
                      (request as any).clientRelationship?.displayName ||
                      proposal.clientName ||
                      request.requesterName,
                    propertyAddress: proposal.propertyAddress || request.propertySnapshot?.address || "",
                    servicesIncluded:
                      proposal.scopeOfWork || request.requestedService || request.notes || "",
                    priceSummary: formatProposalAmount(
                      proposal.monthlyPriceCents,
                      proposal.oneTimePriceCents
                    ),
                    billingSchedule:
                      proposal.monthlyPriceCents != null
                        ? "Monthly"
                        : proposal.oneTimePriceCents != null
                          ? "One-time"
                          : "",
                    specialInstructions: proposal.notes || (request as any).leadNotes || request.notes || "",
                    exceptions: "None specified",
                    serviceFrequency: proposal.serviceFrequency,
                    contractAmountCents: proposal.monthlyPriceCents ?? proposal.oneTimePriceCents,
                    effectiveStartDate: request.requestedDate ?? "",
                    renewalDate: accountForm.renewalDate,
                    scopeOfWork: proposal.scopeOfWork,
                    notes: proposal.notes,
                  }}
                  onToast={(message, type) => {
                    setToast({ message, type });
                  }}
                />
                {commercialAccount && !showAccountForm ? (
                  <div className="rounded-md border border-gray-200 bg-gray-50 p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium uppercase text-gray-500">
                          {t("commercialAccounts.summary")}
                        </p>
                        <h4 className="mt-1 text-base font-semibold text-gray-900">
                          {commercialAccount.clientName}
                        </h4>
                        {commercialAccount.clientRelationship && (
                          <p className="mt-2 inline-flex rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">
                            Client relationship: {commercialAccount.clientRelationship.displayName}
                          </p>
                        )}
                      </div>
                      <span className="badge bg-white text-gray-700 capitalize self-start">
                        {t(`commercialAccounts.statuses.${commercialAccount.status}`)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.contractAmount")}
                        </p>
                        <p className="text-gray-900">
                          {formatPrice(commercialAccount.contractAmountCents)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.frequency")}
                        </p>
                        <p className="text-gray-900">
                          {commercialAccount.serviceFrequency
                            ? t(`leadFrequencies.${commercialAccount.serviceFrequency}`)
                            : t("common.unassigned")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.startDate")}
                        </p>
                        <p className="text-gray-900">{formatDate(commercialAccount.startDate)}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.renewalDate")}
                        </p>
                        <p className="text-gray-900">{formatDate(commercialAccount.renewalDate)}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.assignedManager")}
                        </p>
                        <p className="text-gray-900">
                          {commercialAccount.assignedManagerName ?? t("common.unassigned")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.assignedCleaner")}
                        </p>
                        <p className="text-gray-900">
                          {commercialAccount.assignedCleanerName ?? t("common.unassigned")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">
                          {t("commercialAccounts.assignedTeam")}
                        </p>
                        <p className="text-gray-900">
                          {commercialAccount.assignedTeamName ?? t("common.unassigned")}
                        </p>
                      </div>
                    </div>
                    {commercialAccount.notes && (
                      <div className="border-t pt-3">
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {t("common.notes")}
                        </p>
                        <p className="text-sm text-gray-600 whitespace-pre-wrap">
                          {commercialAccount.notes}
                        </p>
                      </div>
                    )}
                    <button
                      onClick={() => setShowAccountForm(true)}
                      className="btn-secondary text-sm"
                    >
                      {t("commercialAccounts.edit")}
                    </button>
                  </div>
                ) : (commercialAccount || commercialEligibility.eligible) && showAccountForm ? (
                  <div className="rounded-md border border-gray-200 bg-gray-50 p-4 space-y-4">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-gray-500" />
                      <div>
                        <p className="text-xs font-medium uppercase text-gray-500">
                          {t("proposals.nextStep")}
                        </p>
                        <h4 className="text-sm font-semibold text-gray-900">
                          {t("commercialAccounts.create")}
                        </h4>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.clientName")}
                        </label>
                        <input
                          className="input-field text-sm"
                          value={accountForm.clientName}
                          onChange={(e) => setAccountForm({ ...accountForm, clientName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.contactName")}
                        </label>
                        <input
                          className="input-field text-sm"
                          value={accountForm.contactName}
                          onChange={(e) => setAccountForm({ ...accountForm, contactName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("common.email")}
                        </label>
                        <input
                          className="input-field text-sm"
                          value={accountForm.contactEmail}
                          onChange={(e) => setAccountForm({ ...accountForm, contactEmail: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("common.phone")}
                        </label>
                        <input
                          className="input-field text-sm"
                          value={accountForm.contactPhone}
                          onChange={(e) => setAccountForm({ ...accountForm, contactPhone: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.serviceAddress")}
                        </label>
                        <input
                          className="input-field text-sm"
                          value={accountForm.serviceAddress}
                          onChange={(e) => setAccountForm({ ...accountForm, serviceAddress: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.contractAmount")}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className="input-field text-sm"
                          value={accountForm.contractAmount}
                          onChange={(e) => setAccountForm({ ...accountForm, contractAmount: e.target.value })}
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.frequency")}
                        </label>
                        <select
                          className="input-field text-sm"
                          value={accountForm.serviceFrequency}
                          onChange={(e) => setAccountForm({ ...accountForm, serviceFrequency: e.target.value })}
                        >
                          <option value="">{t("common.select")}</option>
                          {(["one_time", "weekly", "biweekly", "monthly", "quarterly", "custom"] as const).map((freq) => (
                            <option key={freq} value={freq}>{t(`leadFrequencies.${freq}`)}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.status")}
                        </label>
                        <select
                          className="input-field text-sm"
                          value={accountForm.status}
                          onChange={(e) => setAccountForm({ ...accountForm, status: e.target.value })}
                        >
                          {(["active", "paused", "ended"] as const).map((status) => (
                            <option key={status} value={status}>
                              {t(`commercialAccounts.statuses.${status}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.startDate")}
                        </label>
                        <input
                          type="date"
                          className="input-field text-sm"
                          value={accountForm.startDate}
                          onChange={(e) => setAccountForm({ ...accountForm, startDate: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.renewalDate")}
                        </label>
                        <input
                          type="date"
                          className="input-field text-sm"
                          value={accountForm.renewalDate}
                          onChange={(e) => setAccountForm({ ...accountForm, renewalDate: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.assignedManager")}
                        </label>
                        <select
                          className="input-field text-sm"
                          value={accountForm.assignedManagerId}
                          onChange={(e) => setAccountForm({ ...accountForm, assignedManagerId: e.target.value })}
                        >
                          <option value="">{t("common.unassigned")}</option>
                          {(managers ?? []).map((manager: any) => (
                            <option key={manager._id} value={manager._id}>{manager.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.assignedCleaner")}
                        </label>
                        <select
                          className="input-field text-sm"
                          value={accountForm.assignedCleanerId}
                          onChange={(e) => setAccountForm({ ...accountForm, assignedCleanerId: e.target.value })}
                        >
                          <option value="">{t("common.unassigned")}</option>
                          {(cleaners ?? []).map((cleaner: any) => (
                            <option key={cleaner._id} value={cleaner._id}>{cleaner.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          {t("commercialAccounts.assignedTeam")}
                        </label>
                        <select
                          className="input-field text-sm"
                          value={accountForm.assignedTeamId}
                          onChange={(e) => setAccountForm({ ...accountForm, assignedTeamId: e.target.value })}
                        >
                          <option value="">{t("common.unassigned")}</option>
                          {(teams ?? []).map((team: any) => (
                            <option key={team._id} value={team._id}>{team.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">
                        {t("common.notes")}
                      </label>
                      <textarea
                        className="input-field text-sm"
                        rows={3}
                        value={accountForm.notes}
                        onChange={(e) => setAccountForm({ ...accountForm, notes: e.target.value })}
                      />
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <button
                        onClick={handleSaveCommercialAccount}
                        disabled={savingAccount}
                        className="btn-primary flex items-center gap-2 text-sm"
                      >
                        <Save className="w-4 h-4" />
                        {savingAccount ? t("common.saving") : t("commercialAccounts.save")}
                      </button>
                      <button
                        onClick={() => setShowAccountForm(false)}
                        className="btn-secondary text-sm"
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  </div>
                ) : commercialEligibility.eligible ? (
                  <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                    <p className="text-xs font-medium uppercase text-gray-500">{t("proposals.nextStep")}</p>
                    <p className="mt-1 text-sm font-semibold text-gray-900">
                      {t("commercialConversion.commercialNextStep")}
                    </p>
                    <p className="mt-1 text-sm text-gray-600">
                      {t("commercialConversion.commercialNextStepDescription")}
                    </p>
                    <button
                      onClick={() => setShowAccountForm(true)}
                      className="btn-primary mt-3 flex items-center gap-2 text-sm"
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      {t("commercialAccounts.create")}
                    </button>
                  </div>
                ) : commercialEligibility.reason === "classification_required" ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-4">
                    <p className="text-xs font-medium uppercase text-amber-700">{t("proposals.nextStep")}</p>
                    <p className="mt-1 text-sm font-semibold text-amber-900">
                      {t("commercialConversion.classificationRequired")}
                    </p>
                    <p className="mt-1 text-sm text-amber-800">
                      {commercialEligibility.source === "property"
                        ? t("commercialConversion.classifyPropertyDescription")
                        : t("commercialConversion.classifyRequestDescription")}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (commercialEligibility.propertyId) {
                          setLocation(`/properties/${commercialEligibility.propertyId}`);
                        } else {
                          document.getElementById("request-lead-classification")?.scrollIntoView({ behavior: "smooth" });
                        }
                      }}
                      className="btn-secondary mt-3 text-sm"
                    >
                      {commercialEligibility.propertyId
                        ? t("commercialConversion.reviewProperty")
                        : t("commercialConversion.classifyRequest")}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-md border border-blue-200 bg-blue-50 p-4">
                    <p className="text-xs font-medium uppercase text-blue-700">{t("proposals.nextStep")}</p>
                    <p className="mt-1 text-sm font-semibold text-blue-900">
                      {t("commercialConversion.residentialNextStep")}
                    </p>
                    <p className="mt-1 text-sm text-blue-800">
                      {t("commercialConversion.residentialNextStepDescription")}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {!request.propertyId &&
                        request.propertySnapshot?.address &&
                        commercialEligibility.mappedPropertyType && (
                        <button
                          type="button"
                          onClick={handleCreateProperty}
                          disabled={creatingProperty}
                          className="btn-secondary text-sm"
                        >
                          {creatingProperty ? t("requests.creating") : t("requests.createProperty")}
                        </button>
                      )}
                      <button type="button" onClick={handleConvert} className="btn-primary text-sm">
                        {t("commercialConversion.scheduleService")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {proposal.scopeOfWork && (
              <div className="border-t pt-3">
                <p className="text-xs font-medium text-gray-500 mb-1">{t("proposals.scopeOfWork")}</p>
                <p className="break-words whitespace-pre-wrap text-sm text-gray-600">{proposal.scopeOfWork}</p>
              </div>
            )}
            {proposal.notes && (
              <div className="border-t pt-3">
                <p className="text-xs font-medium text-gray-500 mb-1">{t("common.notes")}</p>
                <p className="break-words whitespace-pre-wrap text-sm text-gray-600">{proposal.notes}</p>
              </div>
            )}
            {proposal.status === "declined" && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800 flex items-center gap-2">
                <XCircle className="w-4 h-4" />
                {t("proposals.declinedBanner")}
              </div>
            )}
            {(proposal.status === "draft" || proposal.status === "sent") && (
              <div className="rounded-md border border-primary-100 bg-primary-50 p-3 text-sm text-primary-800">
                <p className="font-medium">{t("proposals.nextStep")}</p>
                <p className="mt-1">
                  {proposal.status === "draft"
                    ? t("proposals.nextStepDraft")
                    : t("proposals.nextStepSent")}
                </p>
              </div>
            )}
            {(proposal.status === "draft" || proposal.status === "sent") && proposal.emailReview && (
              <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
                <h4 className="font-semibold">{t("proposals.deliveryReview.title")}</h4>
                <dl className="grid gap-2 break-words sm:grid-cols-2">
                  {([["name", proposal.emailReview.clientName], ["email", proposal.emailReview.email],
                    ["relationship", proposal.emailReview.relationshipName], ["address", proposal.emailReview.propertyAddress]] as const)
                    .map(([field, value]) => <div className="min-w-0" key={field}>
                      <dt className="text-gray-600">{t(`proposals.deliveryReview.${field}`)}</dt>
                      <dd className="break-words font-medium">{value || t("common.unassigned")}</dd>
                    </div>)}
                </dl>
                {!proposal.emailReview.canSend && <p role="status" className="text-amber-900">{t("proposals.deliveryReview.missingEmail")}</p>}
                {proposal.emailReview.mismatch && <p className="text-amber-900">{t("proposals.deliveryReview.mismatch")}</p>}
                {proposal.latestDeliveryAttempt?.recipientEmail && proposal.latestDeliveryAttempt.recipientEmail !== proposal.emailReview.email &&
                  <p className="break-words text-amber-900">{t("proposals.deliveryReview.previousDestination", {
                    email: proposal.latestDeliveryAttempt.recipientEmail,
                  })}</p>}
                {proposal.emailReview.invalidRelationship && <p className="text-amber-900">{t("proposals.deliveryReview.relationshipUnavailable")}</p>}
                {proposal.status === "draft" && <p className="text-gray-600">{t("proposals.deliveryReview.outsideHelp")}</p>}
              </div>
            )}
            <div className="flex gap-2 flex-wrap">
              {proposal.status === "draft" && (
                <button
                  onClick={() => setEditingProposal(true)}
                  className="btn-secondary text-sm"
                >
                  {t("proposals.editProposal")}
                </button>
              )}
              {proposal.status === "draft" && (
                <>
                  <AsyncButton
                    onClick={handleSendProposalEmail}
                    pending={proposalActionLoading === "email"}
                    pendingLabel={t("common.sending")}
                    disabled={!proposal.emailReview?.canSend || proposal.calculatedTotals?.hasUnfinalizedStartingAt || proposalDirty || (proposalActionLoading !== null && proposalActionLoading !== "email")}
                    className="btn-primary flex items-center gap-2 text-sm"
                  >
                    <Send aria-hidden="true" className="w-4 h-4" />
                    {t("proposals.sendProposal")}
                  </AsyncButton>
                  <button
                    onClick={() => handleProposalAction("sent")}
                    disabled={proposal.calculatedTotals?.hasUnfinalizedStartingAt || proposalDirty || proposalActionLoading === "sent"}
                    className="btn-secondary flex items-center gap-2 text-sm"
                  >
                    <Send className="w-4 h-4" />
                    {proposalActionLoading === "sent" ? t("common.saving") : t("proposals.markSentWithoutEmail")}
                  </button>
                </>
              )}
              {proposal.status === "sent" && (
                <>
                  <button onClick={handleReturnToDraft} disabled={proposalActionLoading === "draft"} className="btn-secondary flex items-center gap-2 text-sm">
                    <RotateCcw className="w-4 h-4" />{t("proposals.addOns.returnToDraft")}
                  </button>
                  <AsyncButton
                    onClick={handleSendProposalEmail}
                    pending={proposalActionLoading === "email"}
                    pendingLabel={t("common.sending")}
                    disabled={!proposal.emailReview?.canSend || (proposalActionLoading !== null && proposalActionLoading !== "email")}
                    className="btn-secondary flex items-center gap-2 text-sm"
                  >
                    <Send aria-hidden="true" className="w-4 h-4" />
                    {t("proposals.resendProposal")}
                  </AsyncButton>
                  <button
                    onClick={() => handleProposalAction("accepted")}
                    disabled={proposalActionLoading === "accepted"}
                    className="btn-primary flex items-center gap-2 text-sm"
                  >
                    <Check className="w-4 h-4" />
                    {proposalActionLoading === "accepted" ? t("common.saving") : t("proposals.markAcceptedOutside")}
                  </button>
                  <button
                    onClick={() => handleProposalAction("declined")}
                    disabled={proposalActionLoading === "declined"}
                    className="btn-danger flex items-center gap-2 text-sm"
                  >
                    <XCircle className="w-4 h-4" />
                    {proposalActionLoading === "declined" ? t("common.saving") : t("proposals.markDeclinedOutside")}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        <ConfirmDialog open={!!pricingConfirmation} onOpenChange={open => { if (!open) finishPricingConfirmation(false); }}
          title={t("proposals.pricingSource.confirmTitle")} description={pricingConfirmation}
          confirmLabel={t("proposals.pricingSource.confirmAction")} onConfirm={() => finishPricingConfirmation(true)} />
        <ConfirmDialog open={proposalDiscardOpen} onOpenChange={setProposalDiscardOpen}
          title={t("proposals.v2.discardTitle")} description={t("proposals.v2.discardBody")}
          confirmLabel={t("proposals.v2.discardChanges")} confirmVariant="danger"
          onConfirm={() => { setProposalForm(savedProposalForm); setProposalDiscardOpen(false); setEditingProposal(false); }} />
      </CollapsibleSection>

      {/* Client relationship and portal access */}
      <div id="request-client-portal" className="card mt-4 scroll-mt-24 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-gray-500" />
              <h3 className="text-sm font-semibold text-gray-900">{t("requests.clientPortal.relationship")}</h3>
            </div>
            {(request as any).clientRelationship && canManageClients ? (
              <a
                href={`/clients/${(request as any).clientRelationship._id}`}
                className="inline-flex max-w-full break-words rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700 hover:bg-primary-100"
              >
                {(request as any).clientRelationship.displayName}
              </a>
            ) : (request as any).clientRelationship ? (
              <p className="text-sm text-gray-700">{(request as any).clientRelationship.displayName}</p>
            ) : (
              <p className="text-sm text-gray-500">{t("requests.clientPortal.relationshipHelper")}</p>
            )}
          </div>
          <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-gray-500">{t("requests.clientPortal.title")}</span>
              <span className={`badge ${(request as any).clientPortalStatus === "active" ? "bg-green-100 text-green-700" : (request as any).clientPortalStatus === "pending" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-700"}`}>
                {t(`requests.clientPortal.statuses.${(request as any).clientPortalStatus}`)}
              </span>
            </div>
            {canManageClients && (request as any).clientPortalStatus !== "active" && request.status !== "archived" && (
              <button
                type="button"
                onClick={() => setShowClientInvite(true)}
                disabled={!clientPortalRecipientEmail || sendingClientInvite}
                title={!clientPortalRecipientEmail ? t("requests.clientPortal.missingEmail") : undefined}
                className="btn-secondary flex w-full items-center justify-center gap-2 text-sm sm:w-auto"
              >
                <Send className="h-4 w-4" />
                {(request as any).clientPortalStatus === "pending"
                  ? t("requests.clientPortal.resendInvitation")
                  : t("requests.clientPortal.inviteClient")}
              </button>
            )}
            {canManageClients && !clientPortalRecipientEmail && request.status !== "archived" && (
              <p className="max-w-sm text-xs text-amber-700">{t("requests.clientPortal.missingEmail")}</p>
            )}
            {(request as any).clientPortalStatus === "active" && (
              <p className="text-xs text-green-700">{t("requests.clientPortal.existingAccount")}</p>
            )}
            {!canManageClients && (request as any).clientPortalStatus !== "active" && (
              <p className="max-w-sm text-xs text-amber-700">{t("serviceAgreements.portalAccess.handoff")}</p>
            )}
          </div>
        </div>
        {!(request as any).clientRelationship && (
          <>
            <button
              onClick={handleCreateClientRelationship}
              disabled={creatingClientRelationship}
              className="btn-secondary flex items-center gap-2 text-sm"
            >
              <Link2 className="w-4 h-4" />
              {creatingClientRelationship ? t("requests.creating") : t("requests.clientPortal.createRelationship")}
            </button>
          </>
        )}
      </div>

      {/* Lead Pipeline controls */}
      <CollapsibleSection
        title={t("requests.leadPipeline")}
        subtitle={t("requests.leadPipelineHelper")}
        expanded={leadPipelineExpanded}
        onExpandedChange={handleLeadPipelineExpandedChange}
        className="mt-4"
      >

        {/* Lead Details */}
        <div id="request-lead-classification" className="space-y-3 scroll-mt-24">
          <h4 className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
            {t("requests.leadDetails")}
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.leadType")}
              </label>
              <select
                className="input-field text-sm"
                value={leadTypeVal}
                onChange={(e) => setLeadTypeVal(e.target.value)}
              >
                {([
                  "booking_request",
                  "residential",
                  "str_airbnb",
                  "commercial",
                  "move_out",
                  "post_construction",
                  "other",
                ] as const).map((type) => (
                  <option key={type} value={type}>
                    {t(`leadTypes.${type}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.businessName")}
              </label>
              <input
                className="input-field text-sm"
                value={businessNameVal}
                onChange={(e) => setBusinessNameVal(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.businessContactTitle")}
              </label>
              <input
                className="input-field text-sm"
                value={businessContactTitleVal}
                onChange={(e) => setBusinessContactTitleVal(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.businessWebsite")}
              </label>
              <input
                className="input-field text-sm"
                value={businessWebsiteVal}
                onChange={(e) => setBusinessWebsiteVal(e.target.value)}
                placeholder="https://"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.estimatedContractValue")}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="input-field text-sm"
                value={estimatedValueVal}
                onChange={(e) => setEstimatedValueVal(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("requests.estimatedFrequency")}
              </label>
              <select
                className="input-field text-sm"
                value={estimatedFrequencyVal}
                onChange={(e) => setEstimatedFrequencyVal(e.target.value)}
              >
                <option value="">{t("common.select")}</option>
                {(["one_time", "weekly", "biweekly", "monthly", "quarterly", "custom"] as const).map((freq) => (
                  <option key={freq} value={freq}>
                    {t(`leadFrequencies.${freq}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {t("requests.estimatedFrequencyNotes")}
            </label>
            <input
              className="input-field text-sm"
              value={estimatedFrequencyNotesVal}
              onChange={(e) => setEstimatedFrequencyNotesVal(e.target.value)}
            />
          </div>
          <button
            disabled={savingLeadDetails}
            onClick={async () => {
              setSavingLeadDetails(true);
              try {
                const cents = estimatedValueVal
                  ? Math.round(Number(estimatedValueVal) * 100)
                  : undefined;
                if (
                  estimatedValueVal &&
                  (cents === undefined || !Number.isFinite(cents) || cents < 0)
                ) {
                  throw new Error(t("requests.invalidEstimate"));
                }
                const selectedLeadType = leadTypeVal;
                const result = await updateLeadDetailsMut({
                  userId: user!._id,
                  sessionToken,
                  requestId: request._id,
                  leadType: selectedLeadType as any,
                  businessName: businessNameVal,
                  businessContactTitle: businessContactTitleVal,
                  businessWebsite: businessWebsiteVal,
                  estimatedContractValueCents: cents,
                  estimatedFrequency: (estimatedFrequencyVal || undefined) as any,
                  estimatedFrequencyNotes: estimatedFrequencyNotesVal,
                });
                if (result.leadType !== selectedLeadType) {
                  throw new Error(t("requests.leadDetailsSaveNotConfirmed"));
                }
                setLeadTypeVal(result.leadType);
                setToast({ message: t("requests.leadDetailsSaved"), type: "success" });
              } catch (err: any) {
                setToast({ message: displayError(err), type: "error" });
              } finally {
                setSavingLeadDetails(false);
              }
            }}
            className="btn-secondary flex items-center gap-1.5 text-xs py-1 px-2.5"
          >
            <Save className="w-3 h-3" />
            {savingLeadDetails ? t("common.saving") : t("requests.saveLeadDetails")}
          </button>
        </div>

        {/* Lead Notes */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            {t("requests.leadNotesInternal")}
          </label>
          <textarea
            className="input-field text-sm"
            rows={3}
            maxLength={4000}
            placeholder={t("requests.leadNotesPlaceholder")}
            value={leadNotesVal}
            onChange={(e) => setLeadNotesVal(e.target.value)}
          />
          <div className="flex items-center gap-2 mt-1.5">
            <button
              disabled={savingNotes}
              onClick={async () => {
                setSavingNotes(true);
                try {
                  await updateLeadNotesMut({
                    userId: user!._id,
                    sessionToken,
                    requestId: request._id,
                    leadNotes: leadNotesVal,
                  });
                  setToast({ message: t("requests.notesSaved"), type: "success" });
                } catch (err: any) {
                  setToast({ message: displayError(err), type: "error" });
                } finally {
                  setSavingNotes(false);
                }
              }}
              className="btn-secondary flex items-center gap-1.5 text-xs py-1 px-2.5"
            >
              <Save className="w-3 h-3" />
              {savingNotes ? t("common.saving") : t("requests.saveNotes")}
            </button>
            <span className="text-xs text-gray-400">
              {leadNotesVal.length}/4000
            </span>
          </div>
        </div>

        {/* Next Follow-up */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            {t("requests.nextFollowUp")}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="datetime-local"
              className="input-field min-w-0 flex-1 text-sm"
              value={followUpVal}
              onChange={(e) => setFollowUpVal(e.target.value)}
            />
            <button
              disabled={savingFollowUp}
              onClick={async () => {
                setSavingFollowUp(true);
                try {
                  const ts = followUpVal
                    ? new Date(followUpVal).getTime()
                    : undefined;
                  await updateNextFollowUpMut({
                    userId: user!._id,
                    sessionToken,
                    requestId: request._id,
                    nextFollowUpAt: ts,
                  });
                  setToast({
                    message: ts ? t("requests.followUpSet") : t("requests.followUpCleared"),
                    type: "success",
                  });
                } catch (err: any) {
                  setToast({ message: displayError(err), type: "error" });
                } finally {
                  setSavingFollowUp(false);
                }
              }}
              className="btn-secondary flex w-full items-center justify-center gap-1.5 px-2.5 py-1 text-xs sm:w-auto"
            >
              <Save className="w-3 h-3" />
              {savingFollowUp ? "..." : t("common.save")}
            </button>
            {followUpVal && (
              <button
                onClick={async () => {
                  setFollowUpVal("");
                  setSavingFollowUp(true);
                  try {
                    await updateNextFollowUpMut({
                      userId: user!._id,
                      sessionToken,
                      requestId: request._id,
                      nextFollowUpAt: undefined,
                    });
                    setToast({ message: t("requests.followUpCleared"), type: "success" });
                  } catch (err: any) {
                    setToast({ message: displayError(err), type: "error" });
                  } finally {
                    setSavingFollowUp(false);
                  }
                }}
                className="self-start rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 sm:self-auto"
                title={t("requests.clearFollowUp")}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {(request as any).nextFollowUpAt && (request as any).nextFollowUpAt <= Date.now() && (
            <p className="flex items-center gap-1 text-xs text-red-600 mt-1">
              <AlertCircle className="w-3 h-3" /> {t("requests.overdue")}
            </p>
          )}
        </div>
      </CollapsibleSection>

      {/* Client Feedback link */}
      <div className="card mt-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-gray-500" />
          <h3 className="text-sm font-semibold text-gray-900">
            {t("requests.clientFeedbackLink")}
          </h3>
        </div>
        <p className="text-sm text-gray-500">
          {t("requests.clientFeedbackLinkDesc")}
        </p>
        {portalUrl ? (
          <div className="space-y-2">
            <div className="bg-gray-50 border border-gray-200 rounded-md px-3 py-2 text-sm font-mono text-gray-800 break-all select-all">
              {portalUrl}
            </div>
            <button
              onClick={handleCopyPortalUrl}
              className="btn-secondary flex items-center gap-2 text-sm"
            >
              <Copy className="w-4 h-4" />
              {copiedPortal ? t("requests.copied") : t("requests.copyLink")}
            </button>
          </div>
        ) : (
          <button
            onClick={handleGeneratePortalLink}
            disabled={generatingPortal}
            className="btn-primary flex items-center gap-2 text-sm"
          >
            <MessageSquare className="w-4 h-4" />
            {generatingPortal ? t("requests.generating") : t("requests.generateFeedbackLink")}
          </button>
        )}
      </div>

      {/* Client notes (if any) */}
      {request.clientNotes && (
        <div className="card mt-4 space-y-2">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("requests.clientNotes")}
          </h3>
          <p className="break-words whitespace-pre-wrap text-sm text-gray-600">
            {request.clientNotes}
          </p>
          {request.updatedByClientAt && (
            <p className="text-xs text-gray-400">
              {t("requests.updatedByClient")}{" "}
              {new Date(request.updatedByClientAt).toLocaleString()}
            </p>
          )}
        </div>
      )}

      {/* Latest feedback */}
      {latestFeedback && (
        <div className="card mt-4 space-y-2">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-yellow-500" />
            <h3 className="text-sm font-semibold text-gray-900">
              {t("requests.clientFeedback")}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex gap-0.5">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    s <= latestFeedback.rating
                      ? "fill-yellow-400 text-yellow-400"
                      : "text-gray-300"
                  }`}
                />
              ))}
            </div>
            <span className="text-xs text-gray-400">
              {new Date(latestFeedback.createdAt).toLocaleDateString()}
            </span>
          </div>
          {latestFeedback.comment && (
            <p className="text-sm text-gray-600">{latestFeedback.comment}</p>
          )}
          {(latestFeedback.contactName || latestFeedback.contactEmail) && (
            <p className="text-xs text-gray-400">
              {[latestFeedback.contactName, latestFeedback.contactEmail]
                .filter(Boolean)
                .join(" — ")}
            </p>
          )}
        </div>
      )}

      {/* Decline dialog */}
      <ConfirmDialog
        open={showClientInvite}
        onOpenChange={setShowClientInvite}
        title={t("requests.clientPortal.confirmTitle", { name: request.requesterName })}
        description={
          <div className="space-y-3">
            <p>{t("requests.clientPortal.confirmRecipient")}</p>
            <p className="break-words font-medium text-gray-900">{clientPortalRecipientEmail || t("requests.clientPortal.missingEmail")}</p>
            {(request as any).clientRelationship && request.requesterEmail?.trim().toLowerCase() !== clientPortalRecipientEmail &&
              <p className="text-amber-900">{t("requests.clientPortal.contactMismatch")}</p>}
            <p>{t("requests.clientPortal.inviteAccountHelp")}</p>
            {request.clientPortalStatus === "pending" && <p>{t("requests.clientPortal.replacesInvite")}</p>}
            {(request as any).businessName && <p>{t("requests.clientPortal.company", { company: (request as any).businessName })}</p>}
            <div>
              <p>{t("requests.clientPortal.accessIntro", { name: request.requesterName })}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>{t("requests.clientPortal.access.proposals")}</li>
                <li>{t("requests.clientPortal.access.agreements")}</li>
                <li>{t("requests.clientPortal.access.invoices")}</li>
                <li>{t("requests.clientPortal.access.portal")}</li>
              </ul>
            </div>
          </div>
        }
        confirmLabel={t("requests.clientPortal.sendInvitation")}
        onConfirm={handleInviteClient}
        loading={sendingClientInvite}
      />

      <ConfirmDialog
        open={showDecline}
        onOpenChange={setShowDecline}
        title={t("requests.declineRequest")}
        description={t("requests.declineConfirm", { name: request.requesterName })}
        confirmLabel={t("requests.decline")}
        confirmVariant="danger"
        onConfirm={handleDecline}
        loading={declining}
      />

      {/* Toast */}
    </div>
  );
}
