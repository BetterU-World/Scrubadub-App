import { useEffect, type Dispatch, type SetStateAction } from "react";

type Evaluation = { nextEvaluationAt: number | null; serverNow: number } | null | undefined;

/** A nonce causes a fresh server evaluation; browser time never grants access. */
export function useSubscriptionDeadline(evaluation: Evaluation, refresh: Dispatch<SetStateAction<number>>) {
  const deadline = evaluation?.nextEvaluationAt;
  const serverNow = evaluation?.serverNow;
  useEffect(() => {
    if (deadline == null || serverNow === undefined) return;
    const timer = window.setTimeout(() => refresh(key => key + 1),
      Math.min(2_147_483_647, Math.max(1, deadline - serverNow)));
    const visible = () => { if (document.visibilityState === "visible") refresh(key => key + 1); };
    document.addEventListener("visibilitychange", visible);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", visible); };
  }, [deadline, serverNow, refresh]);
}
