const worker = new URLSearchParams(location.search).get("view") === "worker";
export const useAuth = () => ({ user: { _id: "worker", companyId: "company", role: worker ? "cleaner" : "owner" }, sessionToken: "synthetic" });
export const getStaffSessionToken = () => "synthetic";
