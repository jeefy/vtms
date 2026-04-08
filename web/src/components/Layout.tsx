import type { ReactNode } from "react";

interface LayoutProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  goProDump?: ReactNode;
}

export function Layout({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
  goProDump,
}: LayoutProps) {
  return (
    <div className="layout">
      <header className="layout-header">{statusBar}</header>

      <main className="layout-main">
        <div className="layout-left">
          <section className="layout-map">{map}</section>
          <section className="layout-camera">{camera}</section>
        </div>
        <aside className="layout-gauges">{gauges}</aside>
        <aside className="layout-sdr">{sdr}</aside>
      </main>

      {(lapTimer || goProDump) && (
        <footer className="layout-bottom">
          {lapTimer && <section className="layout-bottom-panel">{lapTimer}</section>}
          {goProDump && <section className="layout-bottom-panel">{goProDump}</section>}
        </footer>
      )}
    </div>
  );
}
