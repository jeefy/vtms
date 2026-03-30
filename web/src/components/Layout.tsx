import type { ReactNode } from "react";

interface LayoutProps {
  statusBar: ReactNode;
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  dtc?: ReactNode;
  firmware?: ReactNode;
  alerts?: ReactNode;
  sessions?: ReactNode;
  strategy?: ReactNode;
  events?: ReactNode;
  checklists?: ReactNode;
}

export function Layout({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
  dtc,
  firmware,
  alerts,
  sessions,
  strategy,
  events,
  checklists,
}: LayoutProps) {
  const hasBottomPanels = lapTimer || dtc || firmware || alerts || sessions || strategy || events || checklists;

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
          {dtc && (
            <section className="layout-bottom-panel">{dtc}</section>
          )}
          {firmware && (
            <section className="layout-bottom-panel">{firmware}</section>
          )}
          {alerts && (
            <section className="layout-bottom-panel">{alerts}</section>
          )}
          {sessions && (
            <section className="layout-bottom-panel">{sessions}</section>
          )}
          {strategy && (
            <section className="layout-bottom-panel">{strategy}</section>
          )}
          {events && (
            <section className="layout-bottom-panel">{events}</section>
          )}
          {checklists && (
            <section className="layout-bottom-panel">{checklists}</section>
          )}
        </footer>
      )}
    </div>
  );
}
