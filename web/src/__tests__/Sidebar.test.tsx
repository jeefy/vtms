import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sidebar } from "../components/Sidebar";

const mockNavigate = vi.fn();
const mockUseRoute = vi.fn();

vi.mock("../contexts/RouterContext", () => ({
  useRoute: () => mockUseRoute(),
}));

describe("Sidebar", () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockUseRoute.mockReset();
  });

  it("renders Checklists as a top-level nav entry", () => {
    mockUseRoute.mockReturnValue({ route: { view: "live" }, navigate: mockNavigate });

    render(<Sidebar />);

    expect(screen.getByRole("button", { name: "Checklists" })).toBeTruthy();
  });

  it("marks Checklists as active when route view is checklists", () => {
    mockUseRoute.mockReturnValue({
      route: { view: "checklists" },
      navigate: mockNavigate,
    });

    render(<Sidebar />);

    const checklistsButton = screen.getByRole("button", { name: "Checklists" });
    expect(checklistsButton.className).toContain("active");
  });

  it("navigates to checklists route when clicked", () => {
    mockUseRoute.mockReturnValue({ route: { view: "events" }, navigate: mockNavigate });

    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Checklists" }));

    expect(mockNavigate).toHaveBeenCalledWith({ view: "checklists" });
  });
});
