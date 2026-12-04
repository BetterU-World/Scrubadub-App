import { useEffect, useState } from "react";
/** Generic public-content cache lease. Neither browser time nor this nonce grants intake permission. */
export function usePublicRefresh() {
  const [refreshKey, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh(key => key + 1), 30_000);
    const visible = () => { if (document.visibilityState === "visible") refresh(key => key + 1); };
    document.addEventListener("visibilitychange", visible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, []);
  return { refreshKey, refresh };
}
