export interface Event {
  id: number;
  name: string;
  track: string | null;
  start_date: string; // ISO date
  end_date: string;
  notes: string | null;
  created_at: string;
}

export interface EventDetail extends Event {
  sessions: EventSession[];
  schedule: ScheduleBlock[];
  checklist: EventChecklistItem[];
}

export interface EventSession {
  event_id: number;
  session_id: number;
  sort_order: number;
  // Joined from sessions table:
  label: string;
  session_date: string;
  driver_name: string | null;
}

export interface ScheduleBlock {
  id: number;
  event_id: number;
  day_offset: number;
  start_time: string; // HH:MM
  end_time: string;
  label: string;
  block_type: "practice" | "qualifying" | "race" | "break" | "other";
  session_id: number | null;
  notes: string | null;
  sort_order: number;
  driver_plans: DriverPlan[];
}

export interface DriverPlan {
  id: number;
  event_id: number;
  schedule_block_id: number;
  driver_id: number;
  driver_name: string; // joined
  stint_order: number;
  planned_laps: number | null;
  notes: string | null;
}

export interface EventChecklistItem {
  id: number;
  event_id: number;
  label: string;
  category: string | null;
  checked: boolean;
  checked_at: string | null;
  checked_by: string | null;
  sort_order: number;
  source_template_id: number | null;
  run_id: number | null;
}

export interface ChecklistRun {
  id: number;
  event_id: number;
  template_id: number | null;
  template_name: string;
  started_at: string;
  signed_off_by: string | null;
  signed_off_at: string | null;
  status: "in_progress" | "completed";
}

export interface ChecklistRunDetail extends ChecklistRun {
  items: EventChecklistItem[];
}

export interface ChecklistTemplate {
  id: number;
  name: string;
  created_at: string;
}

export interface ChecklistTemplateDetail extends ChecklistTemplate {
  items: ChecklistTemplateItem[];
}

export interface ChecklistTemplateItem {
  id: number;
  template_id: number;
  label: string;
  category: string | null;
  sort_order: number;
}
