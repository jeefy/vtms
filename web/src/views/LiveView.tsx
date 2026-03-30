import type { ReactNode } from "react";
import { Layout } from "../components/Layout";

interface LiveViewProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  sessions?: ReactNode;
  checklists?: ReactNode;
}

export function LiveView(props: LiveViewProps) {
  return <Layout {...props} />;
}
