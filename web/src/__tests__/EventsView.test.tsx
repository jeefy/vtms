import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EventsView } from "../views/EventsView";
import type { Event } from "../types/event";

const mockNavigate = vi.fn();
const mockSetActiveEventId = vi.fn();

vi.mock("../contexts/RouterContext", () => ({
  useRoute: () => ({ route: { view: "events" }, navigate: mockNavigate }),
}));

vi.mock("../contexts/ActiveEventContext", () => ({
  useActiveEvent: () => ({
    activeEventId: null,
    setActiveEventId: mockSetActiveEventId,
  }),
}));

vi.mock("../components/events/EventDetail", () => ({
  EventDetail: () => <div data-testid="event-detail" />,
}));

vi.mock("../components/events/EventModal", () => ({
  EventModal: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="event-modal">
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 7,
    name: "Lemons Race 2026",
    track: "Buttonwillow",
    start_date: "2026-06-01",
    end_date: "2026-06-02",
    notes: null,
    created_at: "2026-06-01T00:00:00Z",
    ...overrides,
  };
}

function makeEventsHook(events: Event[] = []) {
  return {
    events,
    loading: false,
    error: null,
    fetchEvents: vi.fn(),
    createEvent: vi.fn(),
    updateEvent: vi.fn(),
    deleteEvent: vi.fn(),
    fetchEventDetail: vi.fn().mockResolvedValue({ ok: false }),
    createScheduleBlock: vi.fn(),
    updateScheduleBlock: vi.fn(),
    deleteScheduleBlock: vi.fn(),
    linkSession: vi.fn(),
    unlinkSession: vi.fn(),
    fetchTemplates: vi.fn().mockResolvedValue({ ok: true, templates: [] }),
    fetchTemplateDetail: vi.fn(),
    createTemplate: vi.fn(),
    deleteTemplate: vi.fn(),
    addTemplateItem: vi.fn(),
    updateTemplateItem: vi.fn(),
    deleteTemplateItem: vi.fn(),
    linkEventToSession: vi.fn(),
  } as unknown as ReturnType<typeof import("../hooks/useEvents").useEvents>;
}

describe("EventsView", () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockSetActiveEventId.mockReset();
  });

  it("shows Edit Schedule actions for events", () => {
    render(<EventsView eventsHook={makeEventsHook([makeEvent()])} />);
    expect(screen.getByRole("button", { name: "Edit Schedule" })).toBeTruthy();
  });

  it("SO-45-D1: Edit Schedule navigation forces schedule tab", () => {
    render(<EventsView eventsHook={makeEventsHook([makeEvent({ id: 7 })])} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Schedule" }));

    expect(mockSetActiveEventId).toHaveBeenCalledWith(7);
    expect(mockNavigate).toHaveBeenCalledWith({
      view: "events",
      eventId: 7,
      tab: "schedule",
    });
  });
});
