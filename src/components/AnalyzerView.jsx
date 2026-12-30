import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  ChevronRight,
  ChevronLeft,
  ZoomIn,
  ZoomOut,
  SplitSquareHorizontal,
  Link as LinkIcon,
  Link2Off,
  Maximize,
  Users,
  Crosshair,
  Check,
  SlidersHorizontal,
  Menu,
  MessageCircle,
} from 'lucide-react';
import { Button } from './ui/Button';
import ScreenPane from './ScreenPane';
import LeftRail from './LeftRail';
import SaveModal from './SaveModal';
import Timeline from './Timeline';
import ExportModal from './ExportModal';
import GoogleAuthButton from './GoogleAuthButton';
import DrivePickerModal from './DrivePickerModal';
import SwingWorkflowControls from './SwingWorkflowControls';
import { videoSavingEnabled } from '../utils/storage';
import { useEscapeClose } from '../hooks/useEscapeClose';

// The floating control bar is sized by a single scale factor rather than an
// explicit width/height, so the buttons, text and scrub track all shrink
// together — dragging it smaller actually gets it out of the way instead of
// just cramming the same big controls into a narrower box.
const BAR_SCALE_KEY = 'swingstr_bar_scale_compact';
const BAR_SCALE_MIN = 0.45;
const BAR_SCALE_MAX = 1;

const clampBarScale = (v) => Math.min(BAR_SCALE_MAX, Math.max(BAR_SCALE_MIN, v));

function readBarScale() {
  try {
    const saved = parseFloat(localStorage.getItem(BAR_SCALE_KEY));
    if (Number.isFinite(saved)) return clampBarScale(saved);
  } catch {
    // storage disabled — fall through to the compact default
  }
  return BAR_SCALE_MIN;
}

export default function AnalyzerView({
  onOpenLibrary,
  inboxCount = 0,
  chatOpen = false,
  onToggleChat = null,
  chatPanel = null,
  workflow,
  layout,
  setLayout,
  sync,
  setSync,
  activeScreen,
  setActiveScreen,
  zooms,
  adjustZoom,
  leftRef,
  rightRef,
  leftVideo,
  rightVideo,
  onUpload,
  onUrlUpload,
  onClearVideo,
  tool,
  setTool,
  color,
  setColor,
  lineWidth,
  setLineWidth,
  speed,
  changeSpeed,
  activeMenu,
  setActiveMenu,
  isPlaying,
  togglePlay,
  stepFrames,
  leftFps,
  rightFps,
  clearShapes,
  undoLastShape,
  openSaveModal,
  playheadStore,
  onGlobalScrub,
  onTimeUpdate,
  onPlayStateChange,
  onLinkedScrub,
  showSequenceModal,
  setShowSequenceModal,
  markers,
  trims,
  activeTrim,
  onSetTrim,
  onClearTrim,
  syncPoints,
  hasSyncOffset,
  syncOffset = 0,
  onSetSyncPoint,
  onClearSyncPoint,
  onSetMarker,
  onRemoveMarker,
  onJumpToMarker,
  onPrevMarker,
  onNextMarker,
  students,
  showSaveModal,
  setShowSaveModal,
  saveData,
  setSaveData,
  saveToStudent,
  currentSwing,
  onUpdateExistingSwing,
  isSignedIn,
  userEmail,
  accessToken,
  onSignIn,
  onSignOut,
  onDriveLoad,
}) {
  const aligned = workflow.comparison.mode === 'aligned';
  const timelinePoints = aligned ? Object.fromEntries(['left', 'right'].map((side) => [side, markers[side].find((m) => m.index === workflow.comparison.anchorPosition - 1)?.time ?? null])) : syncPoints;
  const timelineHasOffset = aligned ? timelinePoints.left != null && timelinePoints.right != null : hasSyncOffset;
  const timelineOffset = aligned && timelineHasOffset ? timelinePoints.left - timelinePoints.right : syncOffset;
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  useEscapeClose(headerMenuOpen, () => setHeaderMenuOpen(false));
  const [editingToolsOpen, setEditingToolsOpen] = useState(false);
  const [drivePickerSide, setDrivePickerSide] = React.useState(null);

  const [barScale, setBarScale] = useState(readBarScale);
  const barRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(BAR_SCALE_KEY, String(barScale));
    } catch {
      // storage disabled — the size just won't survive a restart
    }
  }, [barScale]);

  /**
   * The bar is pinned by its bottom-right corner, so the horizontal gap
   * between the pointer and that corner IS the bar's on-screen width. Divide
   * by its unscaled width and you have the new scale outright — reading the
   * absolute position each move instead of accumulating deltas, so a long
   * drag can't drift away from the cursor.
   */
  const startBarResize = useCallback((e) => {
    const el = barRef.current;
    if (!el) return;
    e.preventDefault();

    const rect = el.getBoundingClientRect(); // already includes the transform
    const unscaledWidth = rect.width / barScale;
    const centerX = rect.left + rect.width / 2;

    // Bar shrinks toward its center, so the grip sits half the scaled width left of center.
    const onMove = (ev) => setBarScale(clampBarScale((2 * (centerX - ev.clientX)) / unscaledWidth));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [barScale]);

  const activateLeft = useCallback(() => setActiveScreen('left'), [setActiveScreen]);
  const activateRight = useCallback(() => setActiveScreen('right'), [setActiveScreen]);
  const uploadLeft = useCallback((e) => onUpload('left', e), [onUpload]);
  const uploadRight = useCallback((e) => onUpload('right', e), [onUpload]);
  const urlUploadLeft = useCallback(() => onUrlUpload('left'), [onUrlUpload]);
  const urlUploadRight = useCallback(() => onUrlUpload('right'), [onUrlUpload]);
  const driveUploadLeft = useCallback(() => setDrivePickerSide('left'), []);
  const driveUploadRight = useCallback(() => setDrivePickerSide('right'), []);
  const clearLeft = useCallback(() => onClearVideo('left'), [onClearVideo]);
  const clearRight = useCallback(() => onClearVideo('right'), [onClearVideo]);

  return (
    <div
      data-editing-open={editingToolsOpen}
      className="analyzer-shell h-screen w-screen bg-gray-900 text-gray-100 flex flex-col font-sans relative"
      onClick={() => { setActiveMenu(null); setHeaderMenuOpen(false); }}
    >
      <DrivePickerModal
        open={!!drivePickerSide}
        accessToken={accessToken}
        onLoadVideo={(side, blob, fileId, fileName) => {
          onDriveLoad(side, blob, fileId, fileName);
          setDrivePickerSide(null);
        }}
        onClose={() => setDrivePickerSide(null)}
      />

      <SaveModal
        show={showSaveModal && videoSavingEnabled()}
        onClose={() => setShowSaveModal(false)}
        students={students}
        saveData={saveData}
        setSaveData={setSaveData}
        onSave={saveToStudent}
        currentSwing={currentSwing}
        onUpdateExisting={onUpdateExistingSwing}
      />

      <ExportModal
        show={showSequenceModal}
        onClose={() => setShowSequenceModal(false)}
        leftRef={leftRef}
        rightRef={rightRef}
        leftVideo={leftVideo}
        rightVideo={rightVideo}
        leftMarkers={markers?.left || []}
        rightMarkers={markers?.right || []}
        syncOffset={syncOffset}
        playbackSpeed={speed}
        workflow={workflow}
      />

      <header className="analyzer-header h-11 bg-gray-900 border-b border-gray-800 flex items-center justify-between px-4 shrink-0 z-20">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/swingstr-logo.jpg"
              alt="Swingstr"
              className="h-8 w-8 rounded-full border-2 border-purple-500 object-cover"
              onError={(e) => {
                e.target.style.display = 'none';
              }}
            />
            <h1 className="font-bold text-lg tracking-tight text-white">
              Swing<span className="text-purple-500">str</span>
            </h1>
          </div>
          {videoSavingEnabled() && <button
            onClick={onOpenLibrary}
            className="text-xs bg-gray-800 px-3 py-1.5 rounded-full hover:bg-gray-700 flex items-center gap-1 border border-gray-700"
          >
            <Users size={12} /> Student Library
            {inboxCount > 0 && (
              <span
                className="ml-1 rounded-full bg-purple-600 px-1.5 text-[10px] font-bold text-white"
                title={`${inboxCount} phone clip${inboxCount === 1 ? '' : 's'} in the Inbox`}
              >
                {inboxCount}
              </span>
            )}
          </button>}
        </div>
        <button
          className="mobile-header-toggle hidden items-center gap-2 rounded-lg bg-gray-800 px-3 text-sm"
          aria-label="View and tools"
          aria-expanded={headerMenuOpen}
          aria-controls="analyzer-header-options"
          onClick={(e) => { e.stopPropagation(); setHeaderMenuOpen((open) => !open); }}
        >
          <Menu size={18} />View & tools
        </button>
        <div id="analyzer-header-options" className={`analyzer-header-options ${headerMenuOpen ? 'is-open' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-4">
          <button
            onClick={() => { setEditingToolsOpen((open) => !open); setHeaderMenuOpen(false); }}
            aria-label={editingToolsOpen ? 'Hide editing tools' : 'Show editing tools'}
            aria-expanded={editingToolsOpen}
            aria-controls="video-editing-tools"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border ${editingToolsOpen ? 'bg-purple-950 text-purple-300 border-purple-600/50' : 'bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700'}`}
          >
            <SlidersHorizontal size={14} />Editing tools
          </button>
          <div className="flex bg-gray-800 rounded-lg p-1">
            <button
              onClick={() => {
                setLayout('single');
                setActiveScreen('left');
                setHeaderMenuOpen(false);
              }}
              aria-label="Single screen layout"
              aria-pressed={layout === 'single'}
              className={`p-1.5 rounded ${layout === 'single' ? 'bg-gray-600 text-white' : 'text-gray-400'}`}
            >
              <Maximize size={18} />
            </button>
            <button
              onClick={() => { setLayout('split'); setHeaderMenuOpen(false); }}
              aria-label="Split screen layout"
              aria-pressed={layout === 'split'}
              className={`p-1.5 rounded ${layout === 'split' ? 'bg-gray-600 text-white' : 'text-gray-400'}`}
            >
              <SplitSquareHorizontal size={18} />
            </button>
          </div>
          {layout === 'split' && (
            <>
              <button
                onClick={() => setSync(!sync)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${sync ? 'bg-purple-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
              >
                {sync ? <LinkIcon size={16} /> : <Link2Off size={16} />}{' '}
                {sync ? 'Linked' : 'Unlinked'}
              </button>
              {sync && (
                <div className="flex items-center gap-1">
                  {/* Left sync point */}
                  <button
                    onClick={() => syncPoints.left != null ? onClearSyncPoint('left') : onSetSyncPoint('left')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                      syncPoints.left != null
                        ? 'bg-amber-600/30 text-amber-400 border border-amber-600/50'
                        : 'bg-gray-800 text-gray-400 hover:bg-gray-700 border border-gray-700'
                    }`}
                    title={syncPoints.left != null ? `L sync: ${syncPoints.left.toFixed(2)}s — click to clear` : 'Set left sync point'}
                  >
                    <Crosshair size={12} />
                    L
                    {syncPoints.left != null ? <Check size={10} /> : null}
                  </button>
                  {/* Right sync point */}
                  <button
                    onClick={() => syncPoints.right != null ? onClearSyncPoint('right') : onSetSyncPoint('right')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                      syncPoints.right != null
                        ? 'bg-amber-600/30 text-amber-400 border border-amber-600/50'
                        : 'bg-gray-800 text-gray-400 hover:bg-gray-700 border border-gray-700'
                    }`}
                    title={syncPoints.right != null ? `R sync: ${syncPoints.right.toFixed(2)}s — click to clear` : 'Set right sync point'}
                  >
                    <Crosshair size={12} />
                    R
                    {syncPoints.right != null ? <Check size={10} /> : null}
                  </button>
                  {hasSyncOffset && (
                    <span className="text-[10px] text-amber-400/60 ml-1">synced</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          {onToggleChat && (
            <button
              onClick={onToggleChat}
              aria-expanded={chatOpen}
              aria-controls="swing-chat"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border ${chatOpen ? 'bg-purple-950 text-purple-300 border-purple-600/50' : 'bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700'}`}
            >
              <MessageCircle size={14} />Swing chat
            </button>
          )}
          <GoogleAuthButton
            isSignedIn={isSignedIn}
            userEmail={userEmail}
            onSignIn={onSignIn}
            onSignOut={onSignOut}
          />
          <Button onClick={() => adjustZoom(-0.2)} title="Zoom out" aria-label="Zoom out">
            <ZoomOut size={18} />
          </Button>
          <span className="w-12 text-center font-mono text-sm text-purple-400 font-bold" aria-live="polite">
            {zooms[activeScreen].toFixed(1)}x
          </span>
          <Button onClick={() => adjustZoom(0.2)} title="Zoom in" aria-label="Zoom in">
            <ZoomIn size={18} />
          </Button>
        </div>
        </div>
      </header>

      <div id="video-editing-tools" hidden={!editingToolsOpen} className="editing-tools-panel shrink-0">
        <SwingWorkflowControls workflow={workflow} activeScreen={activeScreen} markers={markers} leftRef={leftRef} rightRef={rightRef} />
      </div>
      {/* Everything below the header. The video fills the region; the tool
          rail and the transport bar float on glass over it. */}
      <div className="analysis-workspace flex-1 flex overflow-hidden min-w-0 min-h-0">
      <main className="analyzer-main flex-1 min-w-0 min-h-0 flex overflow-hidden bg-black relative">
        {layout === 'split' && <div className="mobile-pane-switch hidden" aria-label="Comparison video">
          {['left', 'right'].map((side) => <button key={side} onClick={() => setActiveScreen(side)} aria-pressed={activeScreen === side} className={activeScreen === side ? 'bg-purple-600 text-white' : 'bg-gray-800 text-gray-300'}>Video {side === 'left' ? 'A' : 'B'}</button>)}
        </div>}
        <div className="analysis-panes flex-1 min-w-0 min-h-0 flex">
        <ScreenPane
          side="left"
          layout={layout}
          active={activeScreen === 'left'}
          ref={leftRef}
          markers={markers.left}
          onUserPause={workflow.pauseComparison}
          comparisonOwned={workflow.comparison.mode === 'aligned'}
          held={workflow.held.left}
          src={leftVideo}
          tool={tool}
          color={color}
          lineWidth={lineWidth}
          playbackRate={speed}
          zoomLevel={zooms.left}
          onActivate={activateLeft}
          onUpload={uploadLeft}
          onUrlUpload={urlUploadLeft}
          onDriveUpload={driveUploadLeft}
          isSignedIn={isSignedIn}
          onClear={clearLeft}
          isSynced={sync}
          onScrub={onLinkedScrub}
          onTimeUpdate={onTimeUpdate}
          onPlayStateChange={onPlayStateChange}
          trimStart={trims.left.start}
          trimEnd={trims.left.end}
        />

        <ScreenPane
            side="right"
            layout={layout}
            active={activeScreen === 'right'}
            containerClassName={layout === 'split' ? 'border-l border-gray-800' : 'hidden'}
            ref={rightRef}
            markers={markers.right}
            onUserPause={workflow.pauseComparison}
          comparisonOwned={workflow.comparison.mode === 'aligned'}
            held={workflow.held.right}
            src={rightVideo}
            tool={tool}
            color={color}
            lineWidth={lineWidth}
            playbackRate={speed}
            zoomLevel={zooms.right}
            onActivate={activateRight}
            onUpload={uploadRight}
            onUrlUpload={urlUploadRight}
            onDriveUpload={driveUploadRight}
            isSignedIn={isSignedIn}
            onClear={clearRight}
            isSynced={sync}
            onScrub={onLinkedScrub}
            onTimeUpdate={onTimeUpdate}
          onPlayStateChange={onPlayStateChange}
            trimStart={trims.right.start}
            trimEnd={trims.right.end}
          />
        </div>
        <LeftRail
          tool={tool}
          setTool={setTool}
          color={color}
          setColor={setColor}
          lineWidth={lineWidth}
          setLineWidth={setLineWidth}
          speed={speed}
          changeSpeed={changeSpeed}
          activeMenu={activeMenu}
          setActiveMenu={setActiveMenu}
          clearShapes={clearShapes}
          undoLastShape={undoLastShape}
          activeTrim={activeTrim}
          onSetTrim={onSetTrim}
          onClearTrim={onClearTrim}
          onExport={() => setShowSequenceModal(true)}
          onSave={openSaveModal}
        />

        {/* Scrubber and transport, floating on glass over the footage, pinned
            to the very bottom and centered on screen. Equal side insets clear
            the tool rail. Scaled from the bottom center so the drag grip on
            the left edge shrinks it evenly from both sides. */}
        <div
          ref={barRef}
          className="analysis-transport footer-mobile-safe absolute bottom-1 left-20 right-20 z-30 rounded-2xl bg-gray-900/45 backdrop-blur-xl border border-white/10 shadow-2xl shadow-black/50 flex flex-col py-1"
          style={{ transform: `scale(${barScale})`, transformOrigin: 'bottom center' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Resize grip. Counter-scaled so it stays the same grabbable size
              no matter how small the bar itself gets. */}
          <div
            onPointerDown={startBarResize}
            onDoubleClick={() => setBarScale(BAR_SCALE_MIN)}
            role="separator"
            aria-label="Resize control bar"
            title="Drag to resize the control bar — double-click to reset"
            className="transport-resize absolute left-0 top-1/2 w-4 h-12 flex items-center justify-center cursor-ew-resize touch-none group"
            style={{ transform: `translate(-50%, -50%) scale(${1 / barScale})` }}
          >
            <div className="w-1 h-9 rounded-full bg-white/25 group-hover:bg-white/70 transition-colors" />
          </div>
          <Timeline
            playheadStore={playheadStore}
            fps={activeScreen === 'left' ? leftFps : rightFps}
            onScrub={onGlobalScrub}
            activeTrim={activeTrim}
            syncPoints={timelinePoints}
            markers={markers}
            activeScreen={activeScreen}
            sync={sync || aligned}
            hasSyncOffset={timelineHasOffset}
            syncOffset={timelineOffset}
            hasBothVideos={layout === 'split' && !!leftVideo && !!rightVideo}
            onJumpTo={onJumpToMarker}
            onSetMarker={onSetMarker}
            onRemoveMarker={onRemoveMarker}
            onPrev={onPrevMarker}
            onNext={onNextMarker}
          />

          <div className="transport-buttons flex items-center justify-center gap-5 pb-1">
            <button
              onClick={() => stepFrames(-1)}
              aria-label="Previous frame"
              title="Previous frame (←)"
              className="w-8 h-8 rounded-full flex items-center justify-center bg-white/5 border border-white/10 text-gray-200 hover:bg-white/15 hover:text-white transition-colors"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              aria-pressed={isPlaying}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              className="w-10 h-10 rounded-full flex items-center justify-center bg-purple-500/80 backdrop-blur border border-purple-300/40 text-white hover:bg-purple-500 shadow-lg shadow-purple-900/40 active:scale-95 transition-all"
            >
              {isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              onClick={() => stepFrames(1)}
              aria-label="Next frame"
              title="Next frame (→)"
              className="w-8 h-8 rounded-full flex items-center justify-center bg-white/5 border border-white/10 text-gray-200 hover:bg-white/15 hover:text-white transition-colors"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      </main>
      {chatPanel}
      </div>
    </div>
  );
}
