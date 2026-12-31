import React, { useState, useRef, useEffect, useCallback } from 'react';
import StudentLibrary from './components/StudentLibrary';
import AnalyzerView from './components/AnalyzerView';
import Toast from './components/Toast';
import SwingChat, { swingChatAvailable } from './components/SwingChat';
import UrlPromptModal from './components/UrlPromptModal';
import { NEW_STUDENT } from './components/SaveModal';

import {
  loadStudents, saveStudents, saveVideoBlob, loadVideoBlob, loadVideoUrl, copyLibraryVideo,
  videoSavingEnabled, libraryLoadError, checkLibraryChangedElsewhere,
  inboxAvailable, listInbox, loadInboxVideo, loadInboxVideoUrl, removeInboxVideo,
} from './utils/storage';
import { useDebouncedEffect } from './hooks/useDebouncedEffect';
import { useVideoSources } from './hooks/useVideoSources';
import useFrameRate from './hooks/useFrameRate';
import { useMarkers } from './hooks/useMarkers';
import { useGoogleAuth } from './hooks/useGoogleAuth';
import { useGoogleDrive } from './hooks/useGoogleDrive';
import { useSwingWorkflow } from './hooks/useSwingWorkflow';
import { useSwingstrControl } from './hooks/useSwingstrControl';
import { serializeMarkers, serializeDrawings } from './utils/swingAnnotations';

const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function Swingstr() {
  const [view, setView] = useState('analyze');
  const [chatOpen, setChatOpen] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showSequenceModal, setShowSequenceModal] = useState(false);
  const [layout, setLayout] = useState('single');
  const [sync, setSync] = useState(false);
  const [activeScreen, setActiveScreen] = useState('left');
  const [isPlaying, setIsPlaying] = useState(false);
  const [zooms, setZooms] = useState({ left: 1.0, right: 1.0 });

  // Playhead clock lives in an external store so only the Timeline re-renders
  // on timeupdate — keeping App, AnalyzerView, and both VideoCanvases quiet.
  const [playheadStore] = useState(() => {
    let snapshot = { time: 0, duration: 0 };
    const listeners = new Set();
    return {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      set: (time, duration = snapshot.duration) => {
        const nextTime = Number.isFinite(time) ? time : 0;
        const nextDuration = Number.isFinite(duration) ? duration : 0;
        if (nextTime === snapshot.time && nextDuration === snapshot.duration) return;
        snapshot = { time: nextTime, duration: nextDuration };
        listeners.forEach((l) => l());
      },
    };
  });

  const [students, setStudents] = useState(() => loadStudents());
  // Read once at startup: if the library file couldn't be read, saving stays
  // paused for the session and a banner says so.
  const [libraryError] = useState(() => libraryLoadError());
  const [saveData, setSaveData] = useState({ studentId: '', label: '', newStudentName: '' });
  const [editingStudent, setEditingStudent] = useState(null);

  const [syncPoints, setSyncPoints] = useState({ left: null, right: null });
  // Virtual trim range per side: { start, end } in seconds, either may be
  // null. The video file is never modified — playback and scrubbing are
  // confined to this window.
  const [toast, setToast] = useState(null); // { message, kind }
  // Side currently waiting on a URL input (null when modal closed)
  const [urlPromptSide, setUrlPromptSide] = useState(null);
  const [tool, setTool] = useState('move');
  const [color, setColor] = useState('#ff3333');
  const [lineWidth, setLineWidth] = useState(3);
  const [speed, setSpeed] = useState(1.0);
  const [activeMenu, setActiveMenu] = useState(null);

  const leftRef = useRef();
  const rightRef = useRef();

  const handleSourceClear = useCallback((side) => {
    setSyncPoints((prev) => ({ ...prev, [side]: null }));
    if (side === activeScreen) {
      playheadStore.set(0, 0);
      setIsPlaying(false);
    }
  }, [activeScreen, playheadStore]);

  const googleAuth = useGoogleAuth();

  const {
    leftVideo, rightVideo, leftFile, rightFile,
    leftLocalPath, rightLocalPath,
    leftDriveFileId, rightDriveFileId,
    handleUpload, handleUrlUpload: setUrlSource, handleDriveLoad, handleLibraryStream, handleClearVideo,
  } = useVideoSources({ onClear: handleSourceClear });
  const leftFps = useFrameRate(leftVideo, leftFile);
  const rightFps = useFrameRate(rightVideo, rightFile);

  const requestUrlUpload = useCallback((side) => {
    setUrlPromptSide(side);
  }, []);

  const handleUrlSubmit = useCallback(async (raw) => {
    if (!urlPromptSide) return null;
    const result = await setUrlSource(urlPromptSide, raw);
    if (!result) setUrlPromptSide(null);
    return result;
  }, [urlPromptSide, setUrlSource]);

  const { streamFile: streamDriveFile } = useGoogleDrive(googleAuth.accessToken);

  const {
    markers,
    setMarker: handleSetMarker,
    removeMarker: handleRemoveMarker,
    clearSide: clearMarkers,
  } = useMarkers();

  // Checkpoints and drawings saved with a swing, waiting for its video to
  // finish loading into a pane. Loading a video wipes both, so they're put
  // back afterwards by the effects further down.
  const pendingRestoreRef = useRef({ left: null, right: null });
  const pendingShapesRef = useRef({ left: null, right: null });
  const [restoreTick, setRestoreTick] = useState(0);
  // Which saved swing (record id) each pane is showing, so annotations can be
  // written back to that swing and nowhere else. Cleared when any other video
  // is loaded into the pane.
  const paneSwingRef = useRef({ left: null, right: null });
  const [paneSwings, setPaneSwings] = useState({ left: null, right: null });
  const pendingSwingRef = useRef({ left: null, right: null });
  const paneSwing = useCallback((side) => paneSwingRef.current[side], []);
  const setPaneSwing = useCallback((side, swingId) => {
    paneSwingRef.current[side] = swingId;
    setPaneSwings((prev) => (prev[side] === swingId ? prev : { ...prev, [side]: swingId }));
  }, []);
  // Which phone Inbox clip each pane is showing, so saving it to a student
  // can clear it from the Inbox. Same pending/current pattern as above.
  const paneInboxRef = useRef({ left: null, right: null });
  const pendingInboxRef = useRef({ left: null, right: null });
  const [inbox, setInbox] = useState([]);

  // Sync the timeline clock whenever the user switches the active pane.
  useEffect(() => {
    const pane = (activeScreen === 'left' ? leftRef : rightRef).current;
    playheadStore.set(pane?.currentTime ?? 0, pane?.duration ?? 0);
  }, [activeScreen, playheadStore]);

  // Opens a video saved on a student's page into the analyzer. Each record
  // type lives somewhere different: desktop disk stream, app storage, Google
  // Drive, or a web link.
  const openSavedVideo = useCallback(async (side, video) => {
    const saved = { markers: video.markers ?? [], drawings: video.drawings ?? [] };
    const currentSrc = side === 'left' ? leftVideo : rightVideo;
    let sameSource = video.source === 'remote' && video.remoteUrl === currentSrc;
    pendingRestoreRef.current[side] = sameSource ? null : saved;
    pendingSwingRef.current[side] = sameSource ? null : video.id;
    try {
      if (video.source === 'idb') {
        const streamed = await loadVideoUrl(video.videoId);
        if (streamed?.url) {
          if (streamed.url === currentSrc) {
            sameSource = true;
            pendingRestoreRef.current[side] = null;
            pendingSwingRef.current[side] = null;
          } else {
            handleLibraryStream(side, streamed.url, streamed.localRelPath ?? null);
          }
        } else {
          const blob = await loadVideoBlob(video.videoId);
          if (!blob) throw new Error("the saved file wasn't found");
          const file = new File([blob], video.label || 'saved-video.mp4', { type: blob.type || 'video/mp4' });
          handleUpload(side, { target: { files: [file] } });
        }
      } else if (video.source === 'drive') {
        const blob = await streamDriveFile(video.driveFileId);
        handleDriveLoad(side, blob, video.driveFileId);
      } else if (video.remoteUrl) {
        const result = await setUrlSource(side, video.remoteUrl);
        if (result?.error) throw new Error(result.error);
      } else {
        throw new Error('this video has no file attached');
      }
    } catch (err) {
      console.error('[openSavedVideo] failed', err);
      const reason = err.message === 'SESSION_EXPIRED' ? 'Google sign-in expired — sign in again' : err.message;
      setToast({ message: `Couldn't open "${video.label}": ${reason}`, kind: 'error' });
      pendingRestoreRef.current[side] = null;
      pendingSwingRef.current[side] = null;
      return;
    }
    if (sameSource) {
      setPaneSwing(side, video.id);
      clearMarkers(side);
      saved.markers.forEach((m) => handleSetMarker(side, m.index, m.time));
      pendingShapesRef.current[side] = saved.drawings;
      setRestoreTick((n) => n + 1);
    }
    if (side === 'right') setLayout('split');
    setActiveScreen(side);
    setView('analyze');
    return true;
  }, [handleUpload, handleDriveLoad, handleLibraryStream, setUrlSource, streamDriveFile, leftVideo, rightVideo, clearMarkers, handleSetMarker, setPaneSwing]);

  // P-markers are timestamps into one particular swing. Loading a new video
  // into a side clears that side's markers; the other side keeps its own, so
  // left and right can hold different swings each with their own positions.
  // A swing opened from the library brings its own checkpoints back.
  const resetSide = useCallback((side) => {
    clearMarkers(side);
    setPaneSwing(side, pendingSwingRef.current[side]);
    pendingSwingRef.current[side] = null;
    paneInboxRef.current[side] = pendingInboxRef.current[side];
    pendingInboxRef.current[side] = null;
    const saved = pendingRestoreRef.current[side];
    if (!saved) return;
    pendingRestoreRef.current[side] = null;
    saved.markers.forEach((m) => handleSetMarker(side, m.index, m.time));
    pendingShapesRef.current[side] = saved.drawings;
  }, [clearMarkers, handleSetMarker, setPaneSwing]);
  useEffect(() => { resetSide('left'); }, [leftVideo, resetSide]);
  useEffect(() => { resetSide('right'); }, [rightVideo, resetSide]);

  // Drawings go back once the pane exists. It may not on the first try: the
  // analyzer isn't on screen while the student library is open.
  useEffect(() => {
    ['left', 'right'].forEach((side) => {
      const drawings = pendingShapesRef.current[side];
      const pane = (side === 'left' ? leftRef : rightRef).current;
      if (!drawings || !pane?.restoreShapes) return;
      pendingShapesRef.current[side] = null;
      if (drawings.length) pane.restoreShapes(drawings);
    });
  }, [leftVideo, rightVideo, view, restoreTick]);

  // A pane's current checkpoints and drawings, in the form saved with a swing.
  const captureAnnotations = useCallback((side) => ({
    markers: serializeMarkers(markers[side]),
    drawings: serializeDrawings((side === 'left' ? leftRef : rightRef).current?.getShapes() ?? []),
  }), [markers]);

  // Put checkpoints and/or drawings onto a pane. markers: null leaves the
  // pane's checkpoints alone; append adds drawings instead of replacing them.
  const applyAnnotations = useCallback((side, { markers: savedMarkers = null, drawings = [] }, { append = false } = {}) => {
    const pane = (side === 'left' ? leftRef : rightRef).current;
    if (!pane?.restoreShapes) throw new Error('Open the analyzer before applying drawings.');
    if (savedMarkers) {
      clearMarkers(side);
      savedMarkers.forEach((m) => handleSetMarker(side, m.index, m.time));
    }
    pane.restoreShapes(drawings, { append });
  }, [clearMarkers, handleSetMarker]);

  const workflow = useSwingWorkflow({ leftRef, rightRef, markers, setMarker: handleSetMarker, removeMarker: handleRemoveMarker, leftVideo, rightVideo });
  const trims = Object.fromEntries(['left', 'right'].map((side) => [side, workflow.selections[side] ? workflow.resolved(side) : { start: null, end: null }]));

  // Debounced — every keystroke in a student's notes textarea would otherwise
  // serialize the whole CRM (#21).
  // The list as last reloaded from disk, so that reload isn't written
  // straight back out.
  const fromDiskRef = useRef(null);
  const reloadStudentsFromDisk = useCallback(() => {
    const fresh = loadStudents();
    fromDiskRef.current = fresh;
    setStudents(fresh);
  }, []);

  useDebouncedEffect(() => {
    if (students === fromDiskRef.current) return;
    saveStudents(students).catch((err) => {
      if (err.code === 'LIBRARY_CONFLICT') {
        reloadStudentsFromDisk();
        setToast({ message: 'Your other Mac updated the library at the same moment, so its version was loaded. Redo your last change if it is missing.', kind: 'error' });
        return;
      }
      console.error('[students] desktop library write failed', err);
      setToast({ message: "Couldn't save the student library. Your last change may be lost.", kind: 'error' });
    });
  }, [students], 300);

  // Pick up changes the other Mac made through the shared library folder,
  // and new clips arriving in the phone Inbox.
  const knownInboxRef = useRef(null);
  const lastInboxSigRef = useRef('');
  const refreshInbox = useCallback(async () => {
    if (!inboxAvailable()) return;
    try {
      const items = await listInbox();
      const names = new Set(items.map((item) => item.name));
      if (knownInboxRef.current) {
        const fresh = items.filter((item) => !knownInboxRef.current.has(item.name));
        if (fresh.length) {
          setToast({ message: fresh.length === 1 ? `New phone clip: ${fresh[0].name}. Open it from the Inbox.` : `${fresh.length} new phone clips in your Inbox.`, kind: 'info' });
        }
      }
      knownInboxRef.current = names;
      const sig = items.map((item) => `${item.name}:${item.size}:${item.mtimeMs}`).join('|');
      if (sig !== lastInboxSigRef.current) {
        lastInboxSigRef.current = sig;
        setInbox(items);
      }
    } catch (err) {
      console.warn('[inbox] listing failed', err);
    }
  }, []);

  useEffect(() => {
    if (!videoSavingEnabled() || libraryError) return undefined;
    refreshInbox();
    const timer = setInterval(async () => {
      if (await checkLibraryChangedElsewhere()) reloadStudentsFromDisk();
      refreshInbox();
    }, 5000);
    return () => clearInterval(timer);
  }, [libraryError, refreshInbox, reloadStudentsFromDisk]);

  const openInboxClip = useCallback(async (side, name) => {
    try {
      pendingInboxRef.current[side] = name;
      pendingSwingRef.current[side] = null;
      pendingRestoreRef.current[side] = null;
      const streamed = await loadInboxVideoUrl(name);
      if (streamed?.url) {
        handleLibraryStream(side, streamed.url, streamed.localRelPath ?? null);
      } else {
        const file = await loadInboxVideo(name);
        handleUpload(side, { target: { files: [file] } });
      }
    } catch (err) {
      console.error('[inbox] open failed', err);
      pendingInboxRef.current[side] = null;
      setToast({ message: `Couldn't open ${name}: ${err.message}`, kind: 'error' });
      return;
    }
    if (side === 'right') setLayout('split');
    setActiveScreen(side);
    setView('analyze');
  }, [handleUpload, handleLibraryStream]);

  const handleSetSyncPoint = useCallback((side) => {
    const ref = side === 'left' ? leftRef : rightRef;
    const time = ref.current?.currentTime ?? 0;
    setSyncPoints((prev) => ({ ...prev, [side]: time }));
  }, []);

  const handleClearSyncPoint = useCallback((side) => {
    setSyncPoints((prev) => ({ ...prev, [side]: null }));
  }, []);

  const handleSetTrim = ((bound) => {
    const ref = activeScreen === 'left' ? leftRef : rightRef;
    if (!ref.current?.hasVideo) return;
    const time = ref.current.currentTime;
    const cur = trims[activeScreen];
    if (bound === 'start' && cur.end != null && time >= cur.end) {
      setToast({ message: 'Trim start must be before the trim end.', kind: 'error' });
      return;
    }
    if (bound === 'end' && cur.start != null && time <= cur.start) {
      setToast({ message: 'Trim end must be after the trim start.', kind: 'error' });
      return;
    }
    try { workflow.setSegment(activeScreen, { kind: 'times', start: cur.start ?? 0, end: cur.end ?? ref.current.duration, [bound]: time }); } catch (error) { setToast({ message: error.message, kind: 'error' }); }
  });

  const handleClearTrim = (() => {
    workflow.clearSegment(activeScreen);
  });

  const hasSyncOffset = sync && syncPoints.left != null && syncPoints.right != null;
  const syncOffset = hasSyncOffset ? syncPoints.left - syncPoints.right : 0;

  const reportError = (error) => setToast({ message: error.message, kind: 'error' });
  const setMarkerIndependent = useCallback((side, index, time) => {
    handleSetMarker(side, index, time);
  }, [handleSetMarker]);
  const goToMarker = (index, side = activeScreen) => {
    workflow.seekPosition(index + 1, sync || workflow.comparison.mode === 'aligned' ? 'both' : side).catch(reportError);
  };

  // Step to the neighbouring checkpoint in `direction`. The 0.05s dead zone
  // keeps a marker we're already parked on from counting as "the next one".
  const stepMarker = ((direction) => {
    const now = playheadStore.getSnapshot().time;
    const list = markers[activeScreen].filter((m) => !(sync || workflow.comparison.mode === 'aligned') || markers[activeScreen === 'left' ? 'right' : 'left'].some((other) => other.index === m.index));
    const candidates = direction > 0
      ? list.filter((m) => m.time > now + 0.05).sort((a, b) => a.time - b.time)
      : list.filter((m) => m.time < now - 0.05).sort((a, b) => b.time - a.time);
    const next = candidates[0];
    if (!next) return;
    workflow.seekPosition(next.index + 1, sync || workflow.comparison.mode === 'aligned' ? 'both' : activeScreen).catch(reportError);
  });

  // Drift correction loop (#6): different decode timings would let the two
  // videos visibly slip apart over a few seconds of synced playback. While
  // playing in sync, run a per-frame check and snap the right video back
  // when it drifts more than ~1 frame at 30fps. The snap is gentle enough
  // that the user only sees an occasional tiny re-seek, not stutter.
  useEffect(() => {
    if (!sync || !isPlaying || workflow.comparison.mode === 'aligned') return undefined;
    let frame = 0;
    const DRIFT_THRESHOLD = 0.06;
    const tick = () => {
      const left = leftRef.current;
      const right = rightRef.current;
      if (left && right) {
        const lt = left.currentTime;
        const expected = Math.max(0, lt - syncOffset);
        const drift = right.currentTime - expected;
        if (Number.isFinite(drift) && Math.abs(drift) > DRIFT_THRESHOLD) {
          right.seekTo(expected);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sync, isPlaying, syncOffset, workflow.comparison.mode]);

  const adjustZoom = useCallback((delta) => {
    setZooms((prev) => {
      const current = prev[activeScreen];
      const newVal = Math.max(1.0, Math.min(4.0, current + delta));
      return { ...prev, [activeScreen]: newVal };
    });
  }, [activeScreen]);

  const togglePlay = (() => {
    if (workflow.comparison.mode === 'aligned') { try { workflow.toggleAligned(speed); } catch (error) { reportError(error); } return; }
    setIsPlaying((prev) => {
      const newState = !prev;
      if (sync) {
        if (newState && hasSyncOffset) {
          // Pre-seek right video to maintain offset before playing
          const leftTime = leftRef.current?.currentTime ?? 0;
          const rightTarget = Math.max(0, leftTime - syncOffset);
          rightRef.current?.seekTo(rightTarget);
        }
        if (newState) {
          leftRef.current?.play();
          rightRef.current?.play();
        } else {
          leftRef.current?.pause();
          rightRef.current?.pause();
        }
      } else {
        const target = activeScreen === 'left' ? leftRef : rightRef;
        if (newState) target.current?.play();
        else target.current?.pause();
      }
      return newState;
    });
  });

  const seek = ((amount) => {
    workflow.pauseComparison();
    if (sync) {
      leftRef.current?.seekRelative(amount);
      rightRef.current?.seekRelative(amount);
    } else {
      const target = activeScreen === 'left' ? leftRef : rightRef;
      target.current?.seekRelative(amount);
    }
  });

  // Frame-exact stepping for the arrow keys and frame buttons. Each video uses
  // its own frame rate; until that's known, fall back to 1/30 s.
  const stepFrames = ((n) => {
    workflow.pauseComparison();
    const step = (ref, fps) => {
      if (fps) ref.current?.stepFrames(n, fps);
      else ref.current?.seekRelative(n / 30);
    };
    if (sync) {
      step(leftRef, leftFps);
      step(rightRef, rightFps);
    } else if (activeScreen === 'left') step(leftRef, leftFps);
    else step(rightRef, rightFps);
  });

  const changeSpeed = ((newSpeed) => {
    workflow.pauseComparison();
    setSpeed(newSpeed);
    leftRef.current?.setPlaybackRate(newSpeed);
    rightRef.current?.setPlaybackRate(newSpeed);
  });

  const clearShapes = useCallback(() => {
    const target = activeScreen === 'left' ? leftRef : rightRef;
    target.current?.clearShapes();
  }, [activeScreen]);

  const undoLastShape = useCallback(() => {
    const target = activeScreen === 'left' ? leftRef : rightRef;
    target.current?.undoShape();
  }, [activeScreen]);

  const handleTimeUpdate = useCallback((time, dur) => {
    playheadStore.set(time, dur);
  }, [playheadStore]);

  // Keep isPlaying honest: the active video reports every play/pause, whoever
  // caused it. Without this, drawing on a playing video left the app thinking
  // it was still playing, so the next spacebar press "paused" an already-paused
  // video and appeared to do nothing.
  const handlePlayStateChange = useCallback((playing) => {
    setIsPlaying(playing);
  }, []);

  const handleLinkedScrub = useCallback((time) => {
    if (sync) {
      leftRef.current?.seekTo(time);
      rightRef.current?.seekTo(hasSyncOffset ? Math.max(0, time - syncOffset) : time);
    }
  }, [sync, hasSyncOffset, syncOffset]);

  // Used by the timeline slider: clamp to the
  // active side's trim window so the UI doesn't visually jump ahead and snap
  // back on the next timeupdate, then seek whichever panes the current
  // sync/active state says should move.
  const scrubTo = ((raw) => {
    workflow.pauseComparison();
    let t = raw;
    const trim = trims[activeScreen];
    if (trim.start != null) t = Math.max(trim.start, t);
    if (trim.end != null) t = Math.min(trim.end, t);
    playheadStore.set(t);
    if (sync) {
      leftRef.current?.seekTo(activeScreen === 'right' && hasSyncOffset ? t + syncOffset : t);
      rightRef.current?.seekTo(activeScreen === 'left' && hasSyncOffset ? Math.max(0, t - syncOffset) : t);
    } else {
      if (activeScreen === 'left') leftRef.current?.seekTo(t);
      else rightRef.current?.seekTo(t);
    }
  });

  const handleGlobalScrub = ((e) => {
    scrubTo(parseFloat(e.target.value));
  });

  // Shared by the Save dialog and local MCP control. Returns the new swing
  // record and student ID, or throws with a user-facing reason.
  const saveSwing = useCallback(async (side, { studentId, newStudentName, label }) => {
    if (!videoSavingEnabled()) throw new Error('Video saving is available only in the desktop app.');
    const targetFile = side === 'left' ? leftFile : rightFile;
    const targetLocalPath = side === 'left' ? leftLocalPath : rightLocalPath;
    const targetVideo = side === 'left' ? leftVideo : rightVideo;
    const targetDriveFileId = side === 'left' ? leftDriveFileId : rightDriveFileId;
    if (!targetVideo) throw new Error('Open a video in that pane first.');
    const existing = studentId ? students.find((s) => s.id === studentId) : null;
    if (studentId && !existing) throw new Error('Student not found.');

    const videoId = newId();
    // Checkpoints and drawings travel with the swing so reopening it later
    // shows the same lesson notes on the video.
    const baseRecord = {
      id: videoId,
      label,
      date: new Date().toLocaleDateString(),
      ...captureAnnotations(side),
    };
    const hasLocalSource = Boolean(targetFile || targetLocalPath);
    // Drive videos store only the file ID — re-fetched from Drive on demand.
    // Local uploads and streamed library/download clips copy into the desktop
    // student folder. Remote URLs stay as links.
    const record = targetDriveFileId
      ? { ...baseRecord, driveFileId: targetDriveFileId, source: 'drive' }
      : hasLocalSource
        ? { ...baseRecord, videoId, source: 'idb' }
        : { ...baseRecord, remoteUrl: targetVideo, source: 'remote' };

    const meta = { studentName: existing?.name ?? newStudentName, label };
    if (targetFile) {
      // The student's name and the clip label shape the on-disk path in the
      // desktop app, so the file is findable in Finder without the app.
      await saveVideoBlob(videoId, targetFile, meta);
    } else if (targetLocalPath) {
      await copyLibraryVideo(videoId, targetLocalPath, meta);
    }

    const savedStudentId = existing ? existing.id : newId();
    if (existing) {
      setStudents((prev) => prev.map((s) => (s.id === savedStudentId ? { ...s, videos: [...(s.videos || []), record] } : s)));
    } else {
      setStudents((prev) => [
        ...prev,
        { id: savedStudentId, name: newStudentName, email: '', phone: '', notes: '', videos: [record] },
      ]);
    }
    setPaneSwing(side, record.id);
    // A filed phone clip now lives under the student, so it leaves the Inbox.
    const inboxName = paneInboxRef.current[side];
    if (hasLocalSource && inboxName) {
      paneInboxRef.current[side] = null;
      removeInboxVideo(inboxName).then(refreshInbox).catch((err) => console.warn('[inbox] remove failed', err));
    }
    return { studentId: savedStudentId, record };
  }, [students, captureAnnotations, leftFile, rightFile, leftLocalPath, rightLocalPath, leftVideo, rightVideo, leftDriveFileId, rightDriveFileId, refreshInbox, setPaneSwing]);

  const activeSwingId = paneSwings[activeScreen];
  const currentSwing = (() => {
    if (!activeSwingId) return null;
    const student = students.find((s) => s.videos?.some((v) => v.id === activeSwingId));
    const swing = student?.videos?.find((v) => v.id === activeSwingId);
    return swing ? { studentId: student.id, studentName: student.name, swingId: swing.id, label: swing.label } : null;
  })();

  const updateCurrentSwing = useCallback(() => {
    if (!currentSwing) return;
    const annotations = captureAnnotations(activeScreen);
    setStudents((prev) => prev.map((s) => (
      s.id !== currentSwing.studentId
        ? s
        : { ...s, videos: (s.videos || []).map((v) => (v.id === currentSwing.swingId ? { ...v, ...annotations } : v)) }
    )));
    setShowSaveModal(false);
    setSaveData({ studentId: '', label: '', newStudentName: '' });
    setToast({ message: `Updated "${currentSwing.label}".`, kind: 'success' });
  }, [currentSwing, captureAnnotations, activeScreen]);

  const openLibrary = useCallback(() => {
    workflow.pauseComparison();
    leftRef.current?.pause();
    rightRef.current?.pause();
    setIsPlaying(false);
    setView('library');
  }, [workflow]);

  const saveToStudent = useCallback(async () => {
    if (!videoSavingEnabled()) return;
    if (!saveData.studentId || !saveData.label) return;
    const isNewStudent = saveData.studentId === NEW_STUDENT;
    const newStudentName = saveData.newStudentName?.trim();
    if (isNewStudent && !newStudentName) return;
    try {
      await saveSwing(activeScreen, isNewStudent
        ? { newStudentName, label: saveData.label }
        : { studentId: saveData.studentId, label: saveData.label });
    } catch (err) {
      console.warn('[saveToStudent] desktop library write failed', err);
      setToast({ message: "Couldn't save the video.", kind: 'error' });
      return;
    }
    setShowSaveModal(false);
    setSaveData({ studentId: '', label: '', newStudentName: '' });
    setToast({ message: 'Saved to student library.', kind: 'success' });
  }, [saveData, activeScreen, saveSwing]);

  useSwingstrControl({
    leftRef, rightRef, students, view, layout, sync, activeScreen, tool, color, lineWidth,
    setView, setLayout, setSync, setActiveScreen, setTool, setColor, setLineWidth,
    togglePlay, scrubTo, seek, stepFrames, changeSpeed, openSavedVideo, workflow,
    handleUpload, setUrlSource, saveSwing, setStudents, newId,
    leftFps, rightFps, captureAnnotations, applyAnnotations,
    paneSwing,
  });

  // Tracks whether P is currently physically held — no native modifier flag
  // exists for letter keys, so this is tracked by hand. Reset on keyup AND
  // on window blur: if the tab loses focus while P is physically down (e.g.
  // alt-tab), the keyup event never fires, and without the blur reset this
  // would get stuck "true" forever, silently turning every future digit
  // press into a "set marker" until the user taps P again to toggle it off.
  const pHeldRef = useRef(false);

  useEffect(() => {
    const handleKeyUp = (e) => {
      if (e.code === 'KeyP') pHeldRef.current = false;
    };
    const handleBlur = () => { pHeldRef.current = false; };
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // Keep one stable keydown listener mounted for the life of the app, reading
  // the latest handlers from a ref instead of tearing down on every render.
  const keyDownRef = useRef(null);
  useEffect(() => {
    const isTextish = (el) =>
      !!el && (el.matches?.(':where(input, textarea, select, [contenteditable=""], [contenteditable="true"])') ?? false);

    keyDownRef.current = (e) => {
      if (view !== 'analyze' || showSaveModal || showSequenceModal || urlPromptSide) return;
      if (isTextish(document.activeElement)) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyZ') {
        e.preventDefault();
        undoLastShape();
        return;
      }
      if (e.code === 'KeyP') {
        pHeldRef.current = true; // a lone P does nothing on its own — no preventDefault
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        if (pHeldRef.current) {
          // One marker per press — stepping is a discrete action; letting it
          // repeat-fire would blow past several markers while the combo is held.
          if (e.repeat) return;
          e.preventDefault();
          stepMarker(dir);
          return;
        }
        e.preventDefault();
        stepFrames(dir);
        return;
      }
      // , . < > step checkpoints too, with or without P held — the shifted
      // pair is what the keycaps actually read, and nothing else uses them.
      if (e.key === ',' || e.key === '<' || e.key === '.' || e.key === '>') {
        if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        stepMarker(e.key === '.' || e.key === '>' ? 1 : -1);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) togglePlay();
        return;
      }
      // M mirrors the active pane left/right (viewing only).
      if (e.code === 'KeyM' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.repeat) return;
        e.preventDefault();
        (activeScreen === 'right' ? rightRef : leftRef).current?.toggleMirror();
        return;
      }
      // Block setting/jumping on auto-repeat to avoid spamming the decoder
      // (#9). Plain-arrow seeks above still respond to repeat.
      if (e.repeat) return;
      const pDigit = pHeldRef.current && e.code?.match(/^Digit([0-9])$/);
      const digitMatch = e.key.match(/^[0-9]$/);
      if (pDigit) {
        const keyIndex = pDigit[1] === '0' ? 9 : parseInt(pDigit[1], 10) - 1;
        e.preventDefault();
        setMarkerIndependent(activeScreen, keyIndex, playheadStore.getSnapshot().time);
      } else if (digitMatch && !e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey) {
        const keyIndex = e.key === '0' ? 9 : parseInt(e.key, 10) - 1;
        e.preventDefault();
        goToMarker(keyIndex);
      }
    };
  });

  useEffect(() => {
    const onKeyDown = (e) => keyDownRef.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const libraryBanner = libraryError && videoSavingEnabled() && (
    <div role="alert" className="fixed top-0 inset-x-0 z-[300] bg-red-700 text-white text-sm px-4 py-2 text-center">
      Swingstr couldn't read your student library, so saving is paused to protect it. {libraryError}
    </div>
  );

  const toastEl = (
    <Toast
      message={toast?.message}
      kind={toast?.kind}
      onDismiss={() => setToast(null)}
    />
  );

  const showingLibrary = view === 'library' && videoSavingEnabled();

  return (
    <>
    {showingLibrary && (
      <StudentLibrary
        students={students}
        setStudents={setStudents}
        editingStudent={editingStudent}
        setEditingStudent={setEditingStudent}
        onBack={() => setView('analyze')}
        onToast={(t) => setToast(t)}
        isSignedIn={googleAuth.isSignedIn}
        accessToken={googleAuth.accessToken}
        onDriveLoad={handleDriveLoad}
        onOpenVideo={openSavedVideo}
        inbox={inbox}
        onOpenInboxClip={openInboxClip}
      />
    )}
    <div className={showingLibrary ? 'hidden' : 'contents'}>
    <AnalyzerView
      onOpenLibrary={openLibrary}
      chatOpen={chatOpen}
      onToggleChat={swingChatAvailable() ? () => setChatOpen((open) => !open) : null}
      chatPanel={swingChatAvailable() && <SwingChat open={chatOpen} onClose={() => setChatOpen(false)} />}
      inboxCount={inbox.length}
      layout={layout}
      setLayout={setLayout}
      sync={sync}
      setSync={setSync}
      activeScreen={activeScreen}
      setActiveScreen={setActiveScreen}
      zooms={zooms}
      adjustZoom={adjustZoom}
      leftRef={leftRef}
      rightRef={rightRef}
      leftVideo={leftVideo}
      rightVideo={rightVideo}
      onUpload={handleUpload}
      onUrlUpload={requestUrlUpload}
      onClearVideo={handleClearVideo}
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
      isPlaying={workflow.comparison.mode === 'aligned' ? workflow.playing : isPlaying}
      togglePlay={togglePlay}
      stepFrames={stepFrames}
      leftFps={leftFps}
      rightFps={rightFps}
      clearShapes={clearShapes}
      undoLastShape={undoLastShape}
      openSaveModal={() => { if (videoSavingEnabled()) setShowSaveModal(true); }}
      playheadStore={playheadStore}
      onGlobalScrub={handleGlobalScrub}
      onTimeUpdate={handleTimeUpdate}
      onPlayStateChange={handlePlayStateChange}
      onLinkedScrub={handleLinkedScrub}
      showSequenceModal={showSequenceModal}
      setShowSequenceModal={setShowSequenceModal}
      workflow={workflow}
      markers={markers}
      trims={trims}
      activeTrim={trims[activeScreen]}
      onSetTrim={handleSetTrim}
      onClearTrim={handleClearTrim}
      syncPoints={syncPoints}
      hasSyncOffset={hasSyncOffset}
      syncOffset={syncOffset}
      onSetSyncPoint={handleSetSyncPoint}
      onClearSyncPoint={handleClearSyncPoint}
      onSetMarker={(index, time) => setMarkerIndependent(activeScreen, index, time)}
      onRemoveMarker={(index) => handleRemoveMarker(activeScreen, index)}
      onJumpToMarker={goToMarker}
      onPrevMarker={() => stepMarker(-1)}
      onNextMarker={() => stepMarker(+1)}
      students={students}
      showSaveModal={showSaveModal}
      setShowSaveModal={setShowSaveModal}
      saveData={saveData}
      setSaveData={setSaveData}
      saveToStudent={saveToStudent}
      currentSwing={currentSwing}
      onUpdateExistingSwing={updateCurrentSwing}
      isSignedIn={googleAuth.isSignedIn}
      userEmail={googleAuth.userEmail}
      accessToken={googleAuth.accessToken}
      onSignIn={googleAuth.signIn}
      onSignOut={googleAuth.signOut}
      onDriveLoad={handleDriveLoad}
    />
    </div>
    <UrlPromptModal
      open={!!urlPromptSide}
      onSubmit={handleUrlSubmit}
      onClose={() => setUrlPromptSide(null)}
    />
    {libraryBanner}
    {toastEl}
    </>
  );
}
