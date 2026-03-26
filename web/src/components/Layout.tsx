import type { ReactNode } from "react";

interface LayoutProps {
  statusBar: ReactNode;
  gopro: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  playback?: ReactNode;
  dtc?: ReactNode;
  firmware?: ReactNode;
}

export function Layout({
  statusBar,
  gopro,
  map,
  gauges,
  sdr,
  lapTimer,
  playback,
  dtc,
  firmware,
}: LayoutProps) {
  const hasBottomPanels = lapTimer || playback || dtc || firmware;

  return (
    <div className="layout">
      <header className="layout-header">{statusBar}</header>

      <main className="layout-main">
        <div className="layout-left">
          <section className="layout-map">{map}</section>
          <section className="layout-gopro">{gopro}</section>
        </div>
        <aside className="layout-gauges">{gauges}</aside>
        <aside className="layout-sdr">{sdr}</aside>
      </main>

      {hasBottomPanels && (
        <footer className="layout-bottom">
          {lapTimer && (
            <section className="layout-bottom-panel">{lapTimer}</section>
          )}
          {playback && (
            <section className="layout-bottom-panel">{playback}</section>
          )}
          {dtc && (
            <section className="layout-bottom-panel">{dtc}</section>
          )}
          {firmware && (
            <section className="layout-bottom-panel">{firmware}</section>
          )}
        </footer>
      )}
    </div>
  );
}
