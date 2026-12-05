import React, { useState } from 'react';
import { Inbox, FolderSync, Play, Columns2 } from 'lucide-react';
import { libraryInfo, chooseLibraryLocation, resetLibraryLocation } from '../utils/storage';

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

function formatWhen(ms) {
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const date = new Date(ms);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * Phone Inbox plus the library-location setting. Clips shared from the phone
 * into <library>/Inbox show here; saving one to a student files it and
 * removes it from the Inbox.
 */
export default function SharedLibraryPanel({ inbox = [], onOpenInboxClip, onToast }) {
  const [info, setInfo] = useState(() => libraryInfo());
  const [busy, setBusy] = useState(false);

  const changeLocation = async () => {
    setBusy(true);
    try {
      const result = await chooseLibraryLocation();
      if (result?.canceled) return;
      onToast?.({
        message: result.mode === 'joined'
          ? 'Joined the shared library. Reloading…'
          : 'Library copied to the new folder. Reloading…',
        kind: 'success',
      });
      // The student list is read once at startup, so start over from the new folder.
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      onToast?.({ message: `Couldn't move the library: ${err.message}`, kind: 'error' });
    } finally {
      setBusy(false);
      setInfo(libraryInfo());
    }
  };

  const useDefault = async () => {
    setBusy(true);
    try {
      await resetLibraryLocation();
      window.location.reload();
    } catch (err) {
      onToast?.({ message: `Couldn't switch back: ${err.message}`, kind: 'error' });
      setBusy(false);
    }
  };

  if (!info) return null;

  return (
    <div className="space-y-4 mb-8">
      <div className="bg-gray-800 p-6 rounded-xl border border-gray-700">
        <h2 className="text-lg font-bold mb-1 flex items-center gap-2">
          <Inbox size={20} /> Phone Inbox
          {inbox.length > 0 && (
            <span className="rounded-full bg-purple-600 px-2 text-xs font-bold">{inbox.length}</span>
          )}
        </h2>
        <p className="text-xs text-gray-400 mb-4">
          Clips you share from your phone into the library&apos;s <span className="font-mono">Inbox</span> folder
          show up here. Save one to a student and it leaves the Inbox.
        </p>
        {inbox.length === 0 ? (
          <p className="text-sm text-gray-500">No new clips.</p>
        ) : (
          <ul className="divide-y divide-gray-700">
            {inbox.slice(0, 12).map((clip) => (
              <li key={clip.name} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{clip.name}</div>
                  <div className="text-xs text-gray-500">{formatWhen(clip.mtimeMs)} · {formatSize(clip.size)}</div>
                </div>
                <button
                  onClick={() => onOpenInboxClip?.('left', clip.name)}
                  className="flex items-center gap-1 rounded bg-purple-600 px-3 py-1.5 text-xs font-bold hover:bg-purple-500"
                >
                  <Play size={12} /> Open
                </button>
                <button
                  onClick={() => onOpenInboxClip?.('right', clip.name)}
                  title="Open in the right pane to compare"
                  aria-label={`Open ${clip.name} in the right pane`}
                  className="flex items-center gap-1 rounded bg-gray-700 px-2 py-1.5 text-xs hover:bg-gray-600"
                >
                  <Columns2 size={12} /> Right
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-gray-800 p-4 rounded-xl border border-gray-700 flex flex-wrap items-center gap-3">
        <FolderSync size={18} className="text-gray-400" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Library location</div>
          <div className="truncate text-xs text-gray-400 font-mono" title={info.dir}>{info.dir}</div>
        </div>
        <button
          onClick={changeLocation}
          disabled={busy}
          className="rounded bg-gray-700 px-3 py-1.5 text-xs font-bold hover:bg-gray-600 disabled:opacity-50"
        >
          {info.isDefault ? 'Share across Macs…' : 'Change…'}
        </button>
        {!info.isDefault && (
          <button
            onClick={useDefault}
            disabled={busy}
            className="rounded px-3 py-1.5 text-xs text-gray-400 hover:text-white disabled:opacity-50"
          >
            Use this Mac&apos;s Documents folder
          </button>
        )}
      </div>
    </div>
  );
}
