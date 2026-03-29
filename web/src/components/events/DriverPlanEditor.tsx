import { useState } from "react";
import type { DriverPlan } from "../../types/event";
import type { Driver } from "../../types/session";

interface DriverPlanEditorProps {
  plans: DriverPlan[];
  blockId: number;
  eventId: number;
  onAdd: (data: {
    driverId: number;
    stintOrder: number;
    plannedLaps?: number;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdate: (
    planId: number,
    data: Partial<{
      driverId: number;
      stintOrder: number;
      plannedLaps: number | null;
      notes: string;
    }>,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDelete: (planId: number) => Promise<{ ok: boolean; error?: string }>;
  drivers: Driver[];
}

export function DriverPlanEditor({
  plans,
  blockId: _blockId,
  eventId: _eventId,
  onAdd,
  onUpdate,
  onDelete,
  drivers,
}: DriverPlanEditorProps) {
  const [addDriverId, setAddDriverId] = useState<number | "">(
    drivers.length > 0 ? drivers[0].id : "",
  );
  const [addLaps, setAddLaps] = useState("");
  const [busy, setBusy] = useState(false);

  const sorted = [...plans].sort((a, b) => a.stint_order - b.stint_order);

  const handleAdd = async () => {
    if (addDriverId === "" || busy) return;
    setBusy(true);
    await onAdd({
      driverId: addDriverId,
      stintOrder: sorted.length + 1,
      plannedLaps: addLaps ? parseInt(addLaps, 10) : undefined,
    });
    setAddLaps("");
    setBusy(false);
  };

  const handleLapsChange = async (planId: number, value: string) => {
    const plannedLaps = value ? parseInt(value, 10) : null;
    await onUpdate(planId, { plannedLaps });
  };

  const handleDriverChange = async (planId: number, value: string) => {
    if (!value) return;
    await onUpdate(planId, { driverId: parseInt(value, 10) });
  };

  return (
    <div className="driver-plan-editor">
      <h5>Driver Plan</h5>
      {sorted.map((plan) => (
        <div key={plan.id} className="driver-plan-row">
          <span className="driver-plan-stint">#{plan.stint_order}</span>
          <select
            value={plan.driver_id}
            onChange={(e) => handleDriverChange(plan.id, e.target.value)}
          >
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            placeholder="Laps"
            value={plan.planned_laps ?? ""}
            onChange={(e) => handleLapsChange(plan.id, e.target.value)}
            min={0}
          />
          <button
            className="driver-plan-remove"
            onClick={() => onDelete(plan.id)}
            title="Remove"
          >
            x
          </button>
        </div>
      ))}

      <div className="driver-plan-add">
        <select
          value={addDriverId}
          onChange={(e) =>
            setAddDriverId(
              e.target.value ? parseInt(e.target.value, 10) : "",
            )
          }
        >
          <option value="">Select driver</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <input
          type="number"
          placeholder="Laps"
          value={addLaps}
          onChange={(e) => setAddLaps(e.target.value)}
          min={0}
        />
        <button onClick={handleAdd} disabled={busy || addDriverId === ""}>
          Add Driver
        </button>
      </div>
    </div>
  );
}
