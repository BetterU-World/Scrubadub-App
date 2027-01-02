export function useAuth() { return { sessionToken: "loopback-only", user: { role: "owner", companyId: "local-company" } }; }
export function getStaffSessionToken() { return "loopback-only"; }
