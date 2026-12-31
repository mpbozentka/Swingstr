import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, Square, SquarePen, X } from 'lucide-react';

const chatApi = () => (typeof window !== 'undefined' ? window.swingstrDesktop?.swingChat : null);

// Desktop only, and only where this Mac's settings turn it on.
// eslint-disable-next-line react-refresh/only-export-components
export const swingChatAvailable = () => Boolean(chatApi());

const EXAMPLES = [
  'What do you see at this frame?',
  'Mark P1 through P10 for me',
  'Draw a line on the spine angle',
];

// Folds one event from the main process into the message list.
function applyEvent(items, event) {
  const last = items[items.length - 1];
  switch (event.type) {
    case 'text-start': return [...items, { kind: 'claude', text: '' }];
    case 'text':
      if (last?.kind !== 'claude') return [...items, { kind: 'claude', text: event.text }];
      return [...items.slice(0, -1), { ...last, text: last.text + event.text }];
    case 'activity':
      // Ten nudges of one line shouldn't fill the panel.
      if (last?.kind === 'activity' && last.text === event.text) return [...items.slice(0, -1), { ...last, count: last.count + 1 }];
      return [...items, { kind: 'activity', text: event.text, count: 1 }];
    case 'approval': return [...items, { kind: 'approval', id: event.id, text: event.text, state: 'open' }];
    case 'approval-closed': return items.map((item) => (item.id === event.id ? { ...item, state: event.allowed ? 'allowed' : 'declined' } : item));
    case 'error':
    case 'notice': return [...items, { kind: event.type, text: event.text }];
    default: return items;
  }
}

function Item({ item, onAnswer }) {
  if (item.kind === 'user') return <div className="self-end max-w-[85%] rounded-2xl rounded-br-md bg-purple-600 px-3 py-2 whitespace-pre-wrap break-words">{item.text}</div>;
  if (item.kind === 'claude') return item.text ? <div className="whitespace-pre-wrap break-words leading-relaxed text-gray-100">{item.text}</div> : null;
  if (item.kind === 'activity') return <div className="text-xs text-gray-400">{item.text}{item.count > 1 ? ` (${item.count})` : ''}</div>;
  if (item.kind === 'approval') {
    return (
      <div className="rounded-xl border border-gray-700 bg-gray-800 p-3">
        <p className="whitespace-pre-wrap break-words">{item.text}</p>
        {item.state === 'open' ? (
          <div className="mt-3 flex gap-2">
            <button onClick={() => onAnswer(item.id, true)} className="rounded-lg bg-purple-600 px-3 py-1.5 text-white hover:bg-purple-500">Allow</button>
            <button onClick={() => onAnswer(item.id, false)} className="rounded-lg bg-gray-700 px-3 py-1.5 text-gray-200 hover:bg-gray-600">Don&apos;t allow</button>
          </div>
        ) : <p className="mt-2 text-xs text-gray-400">{item.state === 'allowed' ? 'Allowed' : 'Not allowed'}</p>}
      </div>
    );
  }
  return <div role={item.kind === 'error' ? 'alert' : undefined} className={`rounded-xl border p-3 break-words ${item.kind === 'error' ? 'border-red-800 bg-red-950/60 text-red-200' : 'border-amber-800 bg-amber-950/50 text-amber-200'}`}>{item.text}</div>;
}

export default function SwingChat({ open, onClose }) {
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  // Follow new text unless the user has scrolled up to read.
  const followRef = useRef(true);

  useEffect(() => chatApi()?.onEvent((event) => {
    if (event.type === 'done') setBusy(false);
    else setItems((current) => applyEvent(current, event));
  }), []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const list = listRef.current;
    if (list && followRef.current) list.scrollTop = list.scrollHeight;
  }, [items, busy, open]);

  const send = async (raw) => {
    const text = raw.trim();
    if (!text || busy) return;
    followRef.current = true;
    setItems((current) => [...current, { kind: 'user', text }]);
    setDraft('');
    setBusy(true);
    const result = await chatApi().send(text).catch((error) => ({ error: error.message }));
    if (result?.error) {
      setItems((current) => [...current, { kind: 'error', text: result.error }]);
      setBusy(false);
    }
  };

  const startOver = async () => {
    await chatApi().reset();
    setItems([]);
    setBusy(false);
    inputRef.current?.focus();
  };

  const waiting = items.some((item) => item.kind === 'approval' && item.state === 'open');

  return (
    <aside id="swing-chat" hidden={!open} aria-label="Swing chat" className={`${open ? 'flex' : 'hidden'} w-96 shrink-0 flex-col border-l border-gray-800 bg-gray-900 text-sm`} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between border-b border-gray-800 px-4 py-2">
        <h2 className="font-semibold">Swing chat</h2>
        <div className="flex gap-1">
          <button onClick={startOver} disabled={!items.length} title="New chat" aria-label="New chat" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-white disabled:opacity-40"><SquarePen size={16} /></button>
          <button onClick={onClose} title="Close chat" aria-label="Close chat" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-white"><X size={16} /></button>
        </div>
      </div>
      <div
        ref={listRef}
        onScroll={(e) => { const el = e.currentTarget; followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
      >
        {!items.length && (
          <div className="flex flex-col items-start gap-2">
            <p className="mb-1 text-gray-300">Ask about the swing on screen, or tell Claude what to do with it.</p>
            {EXAMPLES.map((example) => <button key={example} onClick={() => send(example)} className="rounded-xl border border-gray-700 px-3 py-2 text-left text-gray-200 hover:bg-gray-800">{example}</button>)}
          </div>
        )}
        {items.map((item, index) => <Item key={item.id ?? index} item={item} onAnswer={(id, allow) => chatApi().answer(id, allow)} />)}
        {busy && !waiting && <div role="status" className="flex items-center gap-2 text-xs text-gray-400"><Loader2 size={14} className="animate-spin" />Working</div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="border-t border-gray-800 p-3">
        <div className="flex items-end gap-2 rounded-xl border border-gray-700 bg-gray-800 p-2 focus-within:border-purple-500">
          <textarea
            ref={inputRef}
            value={draft}
            rows={2}
            aria-label="Message"
            placeholder="Ask about this swing"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); }
            }}
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1 text-gray-100 placeholder-gray-500 outline-none"
          />
          {busy
            ? <button type="button" onClick={() => chatApi().stop()} title="Stop" aria-label="Stop" className="rounded-lg bg-gray-700 p-2 text-white hover:bg-gray-600"><Square size={16} fill="currentColor" /></button>
            : <button type="submit" disabled={!draft.trim()} title="Send" aria-label="Send" className="rounded-lg bg-purple-600 p-2 text-white hover:bg-purple-500 disabled:opacity-40"><ArrowUp size={16} /></button>}
        </div>
        <p className="mt-2 text-xs text-gray-500">Frames, student names and notes Claude looks at are sent to Anthropic.</p>
      </form>
    </aside>
  );
}
