import { createContext, useContext, type ReactNode } from "react";
import { useRouter, type Route } from "../hooks/useRouter";

interface RouterContextValue {
  route: Route;
  navigate: (route: Route) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <RouterContext.Provider value={router}>{children}</RouterContext.Provider>
  );
}

export function useRoute() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error("useRoute must be used within RouterProvider");
  return ctx;
}
