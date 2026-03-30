import type { ReactNode } from "react";

interface LayoutProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  checklists?: ReactNode;
}

export function Layout({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
  checklists,
}: LayoutProps) {
  const hasBottomPanels = lapTimer || checklists;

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

      {hasBottomPanels && (
        <footer className="layout-bottom">
          {lapTimer && (
            <section className="layout-bottom-panel">{lapTimer}</section>
          )}
          {checklists && (
            <section className="layout-bottom-panel">{checklists}</section>
          )}
        </footer>
      )}
    </div>
  );
}
