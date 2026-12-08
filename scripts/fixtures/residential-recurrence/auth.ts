export const useAuth = () => ({
  user: {
    _id: "owner",
    companyId: "company",
    role:
      new URLSearchParams(location.search).get("manager") === "1"
        ? "manager"
        : "owner",
    canManageSchedule: true,
    canCreateJobs: true,
    canAssignCleaners: true,
    canManageClients: true,
    canManageBusinessConfiguration: true,
  },
  sessionToken: "synthetic",
});
export const getStaffSessionToken = () => "synthetic";
