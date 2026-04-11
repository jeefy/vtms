import { useState, useEffect } from "react";
import type {
  ChecklistTemplate,
  ChecklistTemplateDetail,
} from "../../types/event";

interface ChecklistTemplateManagerProps {
  templates: ChecklistTemplate[];
  onClose: () => void;
  onCreateTemplate: (
    name: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteTemplate: (
    id: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  onFetchDetail: (
    id: number,
  ) => Promise<
    { ok: true; detail: ChecklistTemplateDetail } | { ok: false; error: string }
  >;
  onAddItem: (
    templateId: number,
    data: { label: string; category?: string; sortOrder?: number },
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateItem: (
    templateId: number,
    itemId: number,
    data: Partial<{ label: string; category: string; sortOrder: number }>,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteItem: (
    templateId: number,
    itemId: number,
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function ChecklistTemplateManager({
  templates,
  onClose,
  onCreateTemplate,
  onDeleteTemplate,
  onFetchDetail,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
}: ChecklistTemplateManagerProps) {
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ChecklistTemplateDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newItemLabel, setNewItemLabel] = useState("");
  const [newItemCategory, setNewItemCategory] = useState("");

  useEffect(() => {
    if (expandedId === null) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    onFetchDetail(expandedId).then((result) => {
      if (result.ok) {
        setDetail(result.detail);
      }
      setDetailLoading(false);
    });
  }, [expandedId, onFetchDetail]);

  const handleCreate = async () => {
    if (!newName.trim() || busy) return;
    setBusy(true);
    await onCreateTemplate(newName.trim());
    setNewName("");
    setBusy(false);
  };

  const handleAddItem = async () => {
    if (!newItemLabel.trim() || !expandedId || busy) return;
    setBusy(true);
    await onAddItem(expandedId, {
      label: newItemLabel.trim(),
      category: newItemCategory.trim() || undefined,
    });
    setNewItemLabel("");
    setNewItemCategory("");
    // Refresh detail
    const result = await onFetchDetail(expandedId);
    if (result.ok) setDetail(result.detail);
    setBusy(false);
  };

  const handleDeleteItem = async (templateId: number, itemId: number) => {
    await onDeleteItem(templateId, itemId);
    // Refresh detail
    const result = await onFetchDetail(templateId);
    if (result.ok) setDetail(result.detail);
  };

  const handleUpdateItem = async (
    templateId: number,
    itemId: number,
    data: Partial<{ label: string; category: string; sortOrder: number }>,
  ) => {
    await onUpdateItem(templateId, itemId, data);
    const result = await onFetchDetail(templateId);
    if (result.ok) setDetail(result.detail);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="template-manager" onClick={(e) => e.stopPropagation()}>
        <div className="template-manager-header">
          <h2>Checklist Templates</h2>
          <button onClick={onClose}>Close</button>
        </div>

        <div className="template-manager-create">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New template name"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
            }}
          />
          <button onClick={handleCreate} disabled={busy || !newName.trim()}>
            Create
          </button>
        </div>

        <ul className="template-manager-list">
          {templates.map((t) => (
            <li key={t.id} className="template-item">
              <div className="template-item-header">
                <span
                  className="template-item-name"
                  onClick={() =>
                    setExpandedId(expandedId === t.id ? null : t.id)
                  }
                >
                  {t.name}
                </span>
                <button
                  className="template-item-delete"
                  onClick={() => onDeleteTemplate(t.id)}
                  title="Delete template"
                >
                  x
                </button>
              </div>

              {expandedId === t.id && (
                <div className="template-item-detail">
                  {detailLoading && <div>Loading...</div>}
                  {detail && !detailLoading && (
                    <>
                      {detail.items.map((item) => (
                        <div key={item.id} className="template-detail-item">
                          <input
                            type="text"
                            value={item.label}
                            onChange={(e) =>
                              handleUpdateItem(t.id, item.id, {
                                label: e.target.value,
                              })
                            }
                          />
                          <input
                            type="text"
                            value={item.category ?? ""}
                            onChange={(e) =>
                              handleUpdateItem(t.id, item.id, {
                                category: e.target.value,
                              })
                            }
                            placeholder="Category"
                          />
                          <button
                            onClick={() => handleDeleteItem(t.id, item.id)}
                            title="Remove"
                          >
                            x
                          </button>
                        </div>
                      ))}
                      <div className="template-add-item">
                        <input
                          type="text"
                          value={newItemLabel}
                          onChange={(e) => setNewItemLabel(e.target.value)}
                          placeholder="New item label"
                        />
                        <input
                          type="text"
                          value={newItemCategory}
                          onChange={(e) =>
                            setNewItemCategory(e.target.value)
                          }
                          placeholder="Category"
                        />
                        <button
                          onClick={handleAddItem}
                          disabled={busy || !newItemLabel.trim()}
                        >
                          Add
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
          {templates.length === 0 && (
            <li className="template-list-empty">No templates yet</li>
          )}
        </ul>
      </div>
    </div>
  );
}
