import { useState } from "react";
import type { EventChecklistItem, ChecklistTemplate } from "../../types/event";

interface ChecklistPanelProps {
  checklist: EventChecklistItem[];
  eventId: number;
  onAddItem: (data: {
    label: string;
    category?: string;
    sortOrder?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateItem: (
    itemId: number,
    data: Partial<{
      label: string;
      category: string;
      checked: boolean;
      checkedBy: string;
      sortOrder: number;
    }>,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteItem: (
    itemId: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  onPopulateFromTemplate: (
    templateId: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  templates: ChecklistTemplate[];
  onManageTemplates: () => void;
}

export function ChecklistPanel({
  checklist,
  eventId: _eventId,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onPopulateFromTemplate,
  templates,
  onManageTemplates,
}: ChecklistPanelProps) {
  const [newLabel, setNewLabel] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [templateId, setTemplateId] = useState<number | "">(
    templates.length > 0 ? templates[0].id : "",
  );

  const checked = checklist.filter((i) => i.checked).length;
  const total = checklist.length;
  const pct = total > 0 ? Math.round((checked / total) * 100) : 0;

  // Group by category
  const groups = new Map<string, EventChecklistItem[]>();
  for (const item of checklist) {
    const cat = item.category ?? "General";
    const existing = groups.get(cat) ?? [];
    existing.push(item);
    groups.set(cat, existing);
  }

  const handleAddItem = async () => {
    if (!newLabel.trim() || busy) return;
    setBusy(true);
    await onAddItem({
      label: newLabel.trim(),
      category: newCategory.trim() || undefined,
    });
    setNewLabel("");
    setNewCategory("");
    setBusy(false);
  };

  const handleLoadTemplate = async () => {
    if (templateId === "" || busy) return;
    setBusy(true);
    await onPopulateFromTemplate(templateId);
    setBusy(false);
  };

  return (
    <div className="checklist-panel">
      <div className="checklist-panel-header">
        <h4>Checklist</h4>
        <div className="checklist-panel-actions">
          <button onClick={onManageTemplates}>Manage Templates</button>
        </div>
      </div>

      <div className="checklist-progress">
        <div className="checklist-progress-bar">
          <div
            className="checklist-progress-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="checklist-progress-text">
          {checked}/{total} ({pct}%)
        </span>
      </div>

      {Array.from(groups.entries()).map(([category, items]) => (
        <div key={category} className="checklist-category">
          <h5 className="checklist-category-title">{category}</h5>
          {items.map((item) => (
            <div key={item.id} className="checklist-item">
              <label className="checklist-item-label">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) =>
                    onUpdateItem(item.id, { checked: e.target.checked })
                  }
                />
                <span
                  className={
                    item.checked ? "checklist-item-done" : ""
                  }
                >
                  {item.label}
                </span>
              </label>
              <button
                className="checklist-item-delete"
                onClick={() => onDeleteItem(item.id)}
                title="Remove"
              >
                x
              </button>
            </div>
          ))}
        </div>
      ))}

      {checklist.length === 0 && (
        <div className="checklist-empty">No checklist items yet</div>
      )}

      <div className="checklist-add-item">
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="New item label"
          onKeyDown={(e) => {
            if (e.key === "Enter") handleAddItem();
          }}
        />
        <input
          type="text"
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          placeholder="Category (optional)"
        />
        <button onClick={handleAddItem} disabled={busy || !newLabel.trim()}>
          Add
        </button>
      </div>

      {templates.length > 0 && (
        <div className="checklist-load-template">
          <select
            value={templateId}
            onChange={(e) =>
              setTemplateId(
                e.target.value ? parseInt(e.target.value, 10) : "",
              )
            }
          >
            <option value="">Select template</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            onClick={handleLoadTemplate}
            disabled={busy || templateId === ""}
          >
            Load Template
          </button>
        </div>
      )}
    </div>
  );
}
