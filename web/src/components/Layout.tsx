import type { ReactNode } from "react";

interface LayoutProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
}

export function Layout({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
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

      {lapTimer && (
        <footer className="layout-bottom">
          <section className="layout-bottom-panel">{lapTimer}</section>
        </footer>
      )}
    </div>
  );
}
