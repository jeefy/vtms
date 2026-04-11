import { useState, useCallback } from "react";
import type { SetupEntry } from "../types/session";

interface SetupSheetProps {
  entries: SetupEntry[];
  onSave: (entries: SetupEntry[]) => Promise<{ ok: boolean; error?: string }>;
  /** Original entries from a copied session, for highlighting changes */
  originalEntries?: SetupEntry[];
}

/** Default categories for new parameters */
const DEFAULT_CATEGORIES = [
  "Suspension",
  "Engine",
  "Tires",
  "Brakes",
  "Aero",
  "Alignment",
  "Differential",
  "Other",
] as const;

export function SetupSheet({ entries, onSave, originalEntries }: SetupSheetProps) {
  const [localEntries, setLocalEntries] = useState<SetupEntry[]>(entries);
  const [changesOnly, setChangesOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState(DEFAULT_CATEGORIES[0] as string);
  const [newParam, setNewParam] = useState("");
  const [newValue, setNewValue] = useState("");
  const [newUnit, setNewUnit] = useState("");

  // Group entries by category
  const categories = new Map<string, SetupEntry[]>();
  for (const entry of localEntries) {
    const list = categories.get(entry.category) ?? [];
    list.push(entry);
    categories.set(entry.category, list);
  }

  // Build original lookup for diff highlighting
  const origMap = new Map<string, string>();
  if (originalEntries) {
    for (const e of originalEntries) {
      origMap.set(`${e.category}::${e.parameter}`, e.value);
    }
  }

  const isChanged = useCallback(
    (entry: SetupEntry) => {
      if (!originalEntries) return false;
      const origVal = origMap.get(`${entry.category}::${entry.parameter}`);
      return origVal === undefined || origVal !== entry.value;
    },
    [originalEntries, origMap],
  );

  const updateEntry = (
    category: string,
    parameter: string,
    field: "value" | "unit",
    val: string,
  ) => {
    setLocalEntries((prev) =>
      prev.map((e) =>
        e.category === category && e.parameter === parameter
          ? { ...e, [field]: val }
          : e,
      ),
    );
  };

  const removeEntry = (category: string, parameter: string) => {
    setLocalEntries((prev) =>
      prev.filter((e) => !(e.category === category && e.parameter === parameter)),
    );
  };

  const addEntry = () => {
    if (!newParam.trim()) return;
    const nextOrder = localEntries.filter((e) => e.category === newCategory).length;
    setLocalEntries((prev) => [
      ...prev,
      {
        category: newCategory,
        parameter: newParam.trim(),
        value: newValue,
        unit: newUnit || null,
        sort_order: nextOrder,
      },
    ]);
    setNewParam("");
    setNewValue("");
    setNewUnit("");
  };

  const handleSave = async () => {
    setBusy(true);
    setError(null);
    const result = await onSave(localEntries);
    if (!result.ok) {
      setError(result.error ?? "Failed to save setup");
    }
    setBusy(false);
  };

  // Filter entries when "changes only" is active
  const displayCategories: Map<string, SetupEntry[]> = changesOnly
    ? new Map(
        [...categories]
          .map(([cat, ents]): [string, SetupEntry[]] => [
            cat,
            ents.filter((e) => isChanged(e)),
          ])
          .filter(([, ents]) => ents.length > 0),
      )
    : categories;

  return (
    <div className="setup-sheet">
      <div className="setup-sheet-header">
        <h3>Setup Sheet</h3>
        {originalEntries && (
          <label className="setup-sheet-toggle">
            <input
              type="checkbox"
              checked={changesOnly}
              onChange={(e) => setChangesOnly(e.target.checked)}
            />
            Changes only
          </label>
        )}
        <button onClick={handleSave} disabled={busy}>
          {busy ? "Saving..." : "Save Setup"}
        </button>
      </div>

      {error && <div className="setup-sheet-error">{error}</div>}

      {[...displayCategories].map(([category, catEntries]) => (
        <details key={category} className="setup-sheet-category" open>
          <summary>{category}</summary>
          <table className="setup-sheet-table">
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Value</th>
                <th>Unit</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {catEntries.map((entry) => (
                <tr
                  key={`${entry.category}-${entry.parameter}`}
                  className={isChanged(entry) ? "setup-changed" : ""}
                >
                  <td>{entry.parameter}</td>
                  <td>
                    <input
                      type="text"
                      value={entry.value}
                      onChange={(e) =>
                        updateEntry(entry.category, entry.parameter, "value", e.target.value)
                      }
                    />
                  </td>
                  <td className="setup-unit">{entry.unit ?? ""}</td>
                  <td>
                    <button
                      className="setup-remove-btn"
                      onClick={() => removeEntry(entry.category, entry.parameter)}
                      title="Remove"
                    >
                      x
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}

      {displayCategories.size === 0 && (
        <p className="setup-sheet-empty">No setup entries yet. Add one below.</p>
      )}

      <div className="setup-sheet-add">
        <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
          {DEFAULT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={newParam}
          onChange={(e) => setNewParam(e.target.value)}
          placeholder="Parameter"
        />
        <input
          type="text"
          value={newValue}
          onChange={(e) => setNewValue(e.target.value)}
          placeholder="Value"
        />
        <input
          type="text"
          value={newUnit}
          onChange={(e) => setNewUnit(e.target.value)}
          placeholder="Unit"
        />
        <button onClick={addEntry} disabled={!newParam.trim()}>
          Add
        </button>
      </div>
    </div>
  );
}
