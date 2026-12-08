const params = new URLSearchParams(location.search);
export const useAuth = () => ({
  user: {
    _id: params.get("view") === "worker" ? "worker" : "owner",
    companyId: "company",
    role:
      params.get("view") === "worker"
        ? "cleaner"
        : params.get("manager") === "1"
          ? "manager"
          : "owner",
    canManageSchedule: true,
    canCreateJobs: true,
    canManageBusinessConfiguration: true,
    canAssignCleaners: true,
  },
  sessionToken: "synthetic",
});
export const getStaffSessionToken = () => "synthetic";
