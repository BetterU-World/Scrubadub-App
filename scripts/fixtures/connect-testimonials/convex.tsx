import { useEffect, useState } from "react";
import { getFunctionName } from "convex/server";
export class ConvexReactClient {
  constructor(...args: unknown[]) {}
}
export function ConvexProvider({ children }: any) {
  return children;
}
export function useQuery(ref: any, args: any) {
  const name = getFunctionName(ref);
  const [data, setData] = useState<any>();
  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/fixture?name=" + encodeURIComponent(name))
        .then((r) => r.json())
        .then((value) => {
          if (active) setData(value);
        });
    void load();
    const timer = setInterval(load, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [name, args === "skip"]);
  return data;
}
export function useMutation() {
  return async (args: any) => {
    await fetch("/fixture", { method: "POST", body: JSON.stringify(args) });
    return { publicId: "a".repeat(40) };
  };
}
