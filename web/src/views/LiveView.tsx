import type { ReactNode } from "react";
import "../styles/live.css";
import { Layout } from "../components/Layout";

interface LiveViewProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  goProDump?: ReactNode;
  alertStrip?: ReactNode;
  alertDrawer?: ReactNode;
}

export function LiveView(props: LiveViewProps) {
  return <Layout {...props} />;
}
