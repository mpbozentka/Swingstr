import React, { useState } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';

// Dropdown value meaning "create a student from the name box".
export const NEW_STUDENT = '__new__';

export default function SaveModal({
  show,
  onClose,
  students,
  saveData,
  setSaveData,
  onSave,
  currentSwing = null,
  onUpdateExisting,
}) {
  const [updating, setUpdating] = useState(false);
  useEscapeClose(show, onClose);
  if (!show) return null;

  const sortedStudents = [...(students || [])].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
  );

  const handleUpdateExisting = async () => {
    if (!onUpdateExisting || updating) return;
    setUpdating(true);
    try {
      await onUpdateExisting();
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-modal-title"
      className="absolute inset-0 z-[100] bg-black/70 flex items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-gray-800 p-6 rounded-xl border border-gray-700 w-96 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="save-modal-title" className="font-bold text-lg mb-4">Save Video to Student</h3>
        {currentSwing && (
          <>
            <div className="p-3.5 rounded-lg bg-purple-950/40 border border-purple-500/40 space-y-3">
              <p className="text-xs text-purple-200 leading-relaxed">
                Currently open from{' '}
                <span className="font-semibold text-white">{currentSwing.studentName}</span>:{' '}
                <span className="font-medium text-purple-100">{currentSwing.label || 'Untitled'}</span>
              </p>
              <button
                type="button"
                onClick={handleUpdateExisting}
                disabled={updating}
                className="w-full bg-purple-600 hover:bg-purple-500 py-2 rounded font-bold text-sm text-white transition-colors disabled:opacity-50"
              >
                {updating ? 'Updating…' : 'Update Saved Swing'}
              </button>
            </div>
            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-gray-700" />
              <span className="text-xs text-gray-400">Or save as a new copy</span>
              <div className="flex-1 h-px bg-gray-700" />
            </div>
          </>
        )}
        <div className="space-y-4">
          <select
            className="w-full bg-gray-900 p-2 rounded border border-gray-600"
            onChange={(e) =>
              setSaveData((prev) => ({ ...prev, studentId: e.target.value }))
            }
            value={saveData.studentId}
          >
            <option value="">Select Student...</option>
            <option value={NEW_STUDENT}>+ New student…</option>
            {sortedStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {saveData.studentId === NEW_STUDENT && (
            <input
              autoFocus
              className="w-full bg-gray-900 p-2 rounded border border-gray-600"
              placeholder="New student's name"
              value={saveData.newStudentName || ''}
              onChange={(e) =>
                setSaveData((prev) => ({ ...prev, newStudentName: e.target.value }))
              }
            />
          )}
          <input
            className="w-full bg-gray-900 p-2 rounded border border-gray-600"
            placeholder="Label"
            value={saveData.label}
            onChange={(e) =>
              setSaveData((prev) => ({ ...prev, label: e.target.value }))
            }
          />
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="flex-1 py-2 rounded text-gray-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              onClick={onSave}
              className={`flex-1 py-2 rounded font-bold ${
                currentSwing
                  ? 'bg-gray-700 hover:bg-gray-600 text-white'
                  : 'bg-purple-600 hover:bg-purple-500'
              }`}
            >
              {currentSwing ? 'Save New Copy' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
