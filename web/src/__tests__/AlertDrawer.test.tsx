import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AlertDrawer } from "../components/AlertDrawer";
import type { FiredAlert } from "../types/alerts";

const makeAlert = (overrides: Partial<FiredAlert> = {}): FiredAlert => ({
  id: "a1",
  ruleId: "r1",
  ruleName: "Test Rule",
  severity: "warning",
  message: "Coolant Temp Warning",
  value: 112.3,
  timestamp: Date.now(),
  acknowledged: false,
  ...overrides,
});

describe("AlertDrawer", () => {
  it("applies open class when open is true", () => {
    const { container } = render(
      <AlertDrawer
        open={true}
        alerts={[]}
        onAcknowledge={vi.fn()}
        onClear={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.querySelector(".alert-drawer--open")).toBeTruthy();
  });

  it("does not apply open class when open is false", () => {
    const { container } = render(
      <AlertDrawer
        open={false}
        alerts={[]}
        onAcknowledge={vi.fn()}
        onClear={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.querySelector(".alert-drawer--open")).toBeNull();
    expect(container.querySelector(".alert-drawer")).toBeTruthy();
  });

  it("renders AlertPanel with alerts", () => {
    render(
      <AlertDrawer
        open={true}
        alerts={[makeAlert()]}
        onAcknowledge={vi.fn()}
        onClear={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("Coolant Temp Warning")).toBeTruthy();
  });

  it("calls onClose when close button is clicked", () => {
    const onClose = vi.fn();
    render(
      <AlertDrawer
        open={true}
        alerts={[]}
        onAcknowledge={vi.fn()}
        onClear={vi.fn()}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByLabelText("Close alert drawer"));
    expect(onClose).toHaveBeenCalled();
  });
});
