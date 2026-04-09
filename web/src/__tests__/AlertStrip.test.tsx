import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AlertStrip } from "../components/AlertStrip";
import type { FiredAlert } from "../types/alerts";

const makeAlert = (overrides: Partial<FiredAlert> = {}): FiredAlert => ({
  id: "a1",
  ruleId: "r1",
  ruleName: "Test Rule",
  severity: "warning",
  message: "Coolant Temp Warning — 112.3°C",
  value: 112.3,
  timestamp: Date.now(),
  acknowledged: false,
  ...overrides,
});

describe("AlertStrip", () => {
  it("renders nothing when toasts is empty", () => {
    const { container } = render(
      <AlertStrip toasts={[]} onDismiss={vi.fn()} onOpenDrawer={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders strips for each toast", () => {
    const toasts = [
      makeAlert({ id: "a1" }),
      makeAlert({ id: "a2", message: "Oil Temp Warning" }),
    ];
    render(
      <AlertStrip toasts={toasts} onDismiss={vi.fn()} onOpenDrawer={vi.fn()} />,
    );
    expect(screen.getByText("Coolant Temp Warning — 112.3°C")).toBeTruthy();
    expect(screen.getByText("Oil Temp Warning")).toBeTruthy();
  });

  it("limits to 5 visible strips", () => {
    const toasts = Array.from({ length: 7 }, (_, i) =>
      makeAlert({ id: `a${i}`, message: `Alert ${i}` }),
    );
    const { container } = render(
      <AlertStrip toasts={toasts} onDismiss={vi.fn()} onOpenDrawer={vi.fn()} />,
    );
    const items = container.querySelectorAll(".alert-strip__item");
    expect(items.length).toBe(5);
  });

  it("sorts by severity: critical first, then warning, then info", () => {
    const toasts = [
      makeAlert({ id: "a1", severity: "info", message: "Info alert" }),
      makeAlert({ id: "a2", severity: "critical", message: "Critical alert" }),
      makeAlert({ id: "a3", severity: "warning", message: "Warning alert" }),
    ];
    const { container } = render(
      <AlertStrip toasts={toasts} onDismiss={vi.fn()} onOpenDrawer={vi.fn()} />,
    );
    const items = container.querySelectorAll(".alert-strip__item");
    expect(items[0].textContent).toContain("Critical alert");
    expect(items[1].textContent).toContain("Warning alert");
    expect(items[2].textContent).toContain("Info alert");
  });

  it("calls onDismiss when ✕ is clicked", () => {
    const onDismiss = vi.fn();
    render(
      <AlertStrip
        toasts={[makeAlert({ id: "a1" })]}
        onDismiss={onDismiss}
        onOpenDrawer={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText("Dismiss alert"));
    expect(onDismiss).toHaveBeenCalledWith("a1");
  });

  it("calls onOpenDrawer when message area is clicked", () => {
    const onOpenDrawer = vi.fn();
    render(
      <AlertStrip
        toasts={[makeAlert({ id: "a1" })]}
        onDismiss={vi.fn()}
        onOpenDrawer={onOpenDrawer}
      />,
    );
    fireEvent.click(screen.getByText("Coolant Temp Warning — 112.3°C"));
    expect(onOpenDrawer).toHaveBeenCalled();
  });
});
