import { actor, useVersion } from "./state";
export function useAuth() {
  useVersion();
  const id = actor();
  return {
    user: {
      _id: id,
      companyId: "company",
      role: id === "owner" ? "owner" : id === "worker" ? "cleaner" : "manager",
      name: id,
      canManageBusinessConfiguration: id === "owner",
    },
    sessionToken: id,
  };
}
export const getStaffSessionToken = actor;
