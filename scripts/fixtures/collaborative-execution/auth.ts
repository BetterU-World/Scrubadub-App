import { useVersion, currentActor, names } from "./state";
export const useAuth = () => {
  useVersion();
  const id = currentActor();
  return {
    user: {
      _id: id,
      name: names[id],
      companyId: "company",
      role: id === "owner" ? "owner" : "cleaner",
      canApproveForms: id === "owner",
      canSeeAllJobs: id === "owner",
    },
    sessionToken: id,
  };
};
export const getStaffSessionToken = currentActor;
