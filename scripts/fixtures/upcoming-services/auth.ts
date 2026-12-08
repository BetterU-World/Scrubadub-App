export const useAuth = () => ({
  user: {
    _id: "manager",
    companyId: "company",
    role: "manager",
    canManageSchedule: true,
    canCreateJobs: true,
    canSeeAllJobs: true,
    canManageBusinessConfiguration: false,
    canAssignCleaners: true,
  },
  sessionToken: "synthetic",
});
export const getStaffSessionToken=()=>"synthetic";
