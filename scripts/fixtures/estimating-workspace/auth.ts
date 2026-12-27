export function useAuth() {
  return {
    user: {
      _id: "fixture-owner",
      companyId: "fixture-company",
      role: "owner",
      name: "Ana Torres",
      companyName: "Bright Harbor — Visual Fixture",
      canManageSalesAndCommercial: true,
      canManageClients: true,
    },
    sessionToken: "local-fixture-only",
    signOut() {},
  };
}
export const getStaffSessionToken = () => "local-fixture-only";
