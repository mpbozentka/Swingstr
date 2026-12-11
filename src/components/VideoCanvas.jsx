import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { Upload, X, Globe, HardDrive, FlipHorizontal2 } from 'lucide-react';
import { renderShape } from '../utils/shapeRenderer';
import { shapeFromCommand, shapeToVideo, mapShape } from '../utils/controlShapes';
import { annotationVisible, validateVisibility } from '../utils/annotationTiming';
import { seekDecoded, createExportVideo, releaseVideo } from '../utils/decodedVideo';
import { outputSize, sheetLayout, drawAgentFrame } from '../utils/agentFrames';
import { getHandlesForShape, hitTestHandle, findShapeAtPos, updateShapeWithHandle } from '../utils/shapeEditing';

// crypto.randomUUID only exists on https/localhost; phones testing the dev
// server over plain http on the LAN don't have it.
const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const VideoCanvas = forwardRef(
  (
    {
      src,
      tool,
      color,
      lineWidth,
      playbackRate,
      zoomLevel,
      isActive,
      onActivate,
      onUpload,
      onUrlUpload,
      onDriveUpload,
      isSignedIn,
      onClear,
      onTimeUpdate,
      onPlayStateChange,
      trimStart,
      trimEnd,
      markers = [],
      comparisonOwned = false,
      onUserPause,
    },
    ref
  ) => {
    const videoRef = useRef(null);
    const surfaceRef = useRef(null);
    const frameRef = useRef(null);
    const sourceRef = useRef(null);
    const sourceId = src;
    // Hand-drawn shapes always show for the whole video (Mitchell, 2026-11-02).
    // The scope picker was removed on 2026-10-27, so nothing can narrow it.
    const drawingScope = { kind: 'all' };
    const [scopeError, setScopeError] = useState('');
    // Mirror flips the picture left/right for viewing only, so a lefty can be
    // compared with a righty. The file is never touched. Drawings stay stored
    // in the source's own coordinates and are flipped on the way to the
    // screen, so they stick to the body whichever way the video faces.
    const [mirrored, setMirrored] = useState(false);
    const flipX = ({ x, y }) => ({ x: 1 - x, y });
    const currentRect = () => computeVideoRect(videoRef.current, containerRef.current);
    const displayed = (shape, rect) => {
      if (shape.coordinates !== 'source') return shape;
      const r = rect ?? currentRect();
      return mapShape(shape, ({ x, y }) => ({ x: r.x + (mirrored ? 1 - x : x) * r.w, y: r.y + y * r.h }));
    };
    const canonical = (shape) => { const s = shapeToVideo(shape, currentRect()); return { ...(mirrored ? mapShape(s, flipX) : s), coordinates: 'source' }; };
    const eligible = (shape) => annotationVisible(shape, { time: videoRef.current?.currentTime ?? 0, frame: frameRef.current, markers });
    const currentVisibility = () => drawingScope.kind === 'frame' ? { kind: 'frame', mediaTime: frameRef.current?.mediaTime } : { ...drawingScope };
    const metadata = () => ({ id: newId(), sourceId, visibility: currentVisibility(), showAngleLabel: false });
    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const drawRef = useRef(null);
    const rafIdRef = useRef(0);

    const scheduleDraw = useCallback(() => {
      if (rafIdRef.current) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = 0;
        drawRef.current?.();
      });
    }, []);

    const [isDragOver, setIsDragOver] = useState(false);
    const [panX, setPanX] = useState(0);
    const [panY, setPanY] = useState(0);
    const isPanning = useRef(false);
    const lastPointerPos = useRef({ x: 0, y: 0 });
    const [shapes, setShapes] = useState([]);
    // Mirror of `shapes` so the imperative handle (and async capture loops)
    // can read the latest array without needing a re-bind. (#8)
    const shapesRef = useRef([]);
    useEffect(() => { shapesRef.current = shapes; }, [shapes]);

    // Trim range mirror so the imperative seek handlers and the playback
    // loop always read the latest values without re-binding (same pattern
    // as shapesRef above).
    const trimRef = useRef({ start: null, end: null });
    useEffect(() => {
      trimRef.current = { start: trimStart ?? null, end: trimEnd ?? null };
    }, [trimStart, trimEnd]);

    const clampToTrim = useCallback((t) => {
      const { start, end } = trimRef.current;
      if (start != null && t < start) return start;
      if (end != null && t > end) return end;
      return t;
    }, []);

    // While playing with a trim range active, keep the playhead inside the
    // trim window: loop back to the in-point when the out-point is reached.
    // Only runs rAF while the video is actively playing and a trim bound exists.
    const hasTrim = trimStart != null || trimEnd != null;
    useEffect(() => {
      const vid = videoRef.current;
      if (!vid || !src || comparisonOwned || !hasTrim) return undefined;
      let frame = 0;
      const tick = () => {
        frame = 0;
        const { start, end } = trimRef.current;
        if (!vid.paused) {
          if (end != null && vid.currentTime >= end) {
            vid.currentTime = start ?? 0;
          } else if (start != null && vid.currentTime < start - 0.05) {
            // Native `loop` wrapped back to 0 — jump forward to the in-point.
            vid.currentTime = start;
          }
          frame = requestAnimationFrame(tick);
        }
      };
      const startLoop = () => {
        if (!frame && !vid.paused) {
          frame = requestAnimationFrame(tick);
        }
      };
      const stopLoop = () => {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      };
      vid.addEventListener('play', startLoop);
      vid.addEventListener('pause', stopLoop);
      vid.addEventListener('ended', stopLoop);
      if (!vid.paused) startLoop();
      return () => {
        stopLoop();
        vid.removeEventListener('play', startLoop);
        vid.removeEventListener('pause', stopLoop);
        vid.removeEventListener('ended', stopLoop);
      };
    }, [src, comparisonOwned, hasTrim]);

    useEffect(() => {
      sourceRef.current = src;
      shapesRef.current = []; setShapes([]); frameRef.current = null; setMirrored(false);
      setSelectedIndex(-1); setPoints([]); setCurrentShape(null);
      const video = videoRef.current;
      if (!video?.requestVideoFrameCallback) return undefined;
      let id;
      const tick = (_now, meta) => {
        frameRef.current = { mediaTime: meta.mediaTime, presentedFrames: meta.presentedFrames };
        video._swingstrFrame = frameRef.current;
        scheduleDraw();
        id = video.requestVideoFrameCallback(tick);
      };
      id = video.requestVideoFrameCallback(tick);
      return () => video.cancelVideoFrameCallback(id);
    }, [src, scheduleDraw]);

    const [currentShape, setCurrentShape] = useState(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [points, setPoints] = useState([]);
    const [selectedIndex, setSelectedIndex] = useState(-1);
    const draggingHandle = useRef(null);
    // Live freehand strokes paint into this ref instead of state to avoid an
    // O(n) state rebuild per pointermove; the canvas redraws via `draw()` deps
    // which still pick up shape changes when the gesture commits. (#22)
    const livePointsRef = useRef(null);
    // Leaving the angle tool abandons a half-placed angle; otherwise its
    // points reappear (and get reused) the next time the tool is picked.
    useEffect(() => { if (tool !== 'angle') setPoints([]); }, [tool]);
    // Unfinished angle points in normalized video coordinates, so control
    // clients can see what's on screen before the third click.
    const pendingAnglePoints = () => {
      if (tool !== 'angle' || !points.length || !containerRef.current) return [];
      const r = computeVideoRect(videoRef.current, containerRef.current);
      return points.map((p) => { const x = (p.x - r.x) / r.w; return { x: mirrored ? 1 - x : x, y: (p.y - r.y) / r.h }; });
    };

    /**
     * Compute the rect (in container/canvas pixels) where the video is
     * actually drawn after object-contain letterboxing. Shapes are stored in
     * container-pixel coordinates, so any code that wants to stamp them onto
     * a video-resolution canvas needs this rect to do the inverse mapping
     * (#5).
     */
    const computeVideoRect = (vid, container) => {
      let x = 0, y = 0, w = container.clientWidth, h = container.clientHeight;
      if (vid?.videoWidth && w && h) {
        const rVid = vid.videoWidth / vid.videoHeight;
        const rCan = w / h;
        if (rCan > rVid) {
          const newW = h * rVid;
          x = (w - newW) / 2;
          w = newW;
        } else {
          const newH = w / rVid;
          y = (h - newH) / 2;
          h = newH;
        }
      }
      return { x, y, w, h };
    };

    /**
     * The part of the source currently visible after zoom/pan, as a
     * normalized crop. Exports default to it so they match the screen.
     */
    const getViewCrop = () => {
      const full = { x: 0, y: 0, w: 1, h: 1 };
      const vid = videoRef.current;
      const container = containerRef.current;
      if (!vid?.videoWidth || !container?.clientWidth || zoomLevel === 1) return full;
      const r = computeVideoRect(vid, container);
      const unview = (s, pan, centre) => (s - pan - centre) / zoomLevel + centre;
      const cw = container.clientWidth, ch = container.clientHeight;
      const x0 = Math.max(r.x, unview(0, panX, cw / 2)), x1 = Math.min(r.x + r.w, unview(cw, panX, cw / 2));
      const y0 = Math.max(r.y, unview(0, panY, ch / 2)), y1 = Math.min(r.y + r.h, unview(ch, panY, ch / 2));
      if (x1 <= x0 || y1 <= y0) return full;
      const round = (n) => Math.round(n * 10000) / 10000;
      const x = round((x0 - r.x) / r.w), y = round((y0 - r.y) / r.h);
      const w = Math.min(1 - x, round((x1 - x0) / r.w));
      // Mirrored, the left of the screen is the right of the source.
      return { x: mirrored ? Math.max(0, round(1 - x - w)) : x, y, w, h: Math.min(1 - y, round((y1 - y0) / r.h)) };
    };

    const takeSnapshot = (async () => {
      if (!videoRef.current || !canvasRef.current || !containerRef.current)
        return null;
      const vid = videoRef.current;
      if (vid.videoWidth === 0) return null;

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = vid.videoWidth;
      tempCanvas.height = vid.videoHeight;
      const ctx = tempCanvas.getContext('2d');

      try {
        ctx.drawImage(vid, 0, 0, tempCanvas.width, tempCanvas.height);
      } catch (e) {
        console.warn('Snapshot: CORS or drawImage failed', e.message);
        return null;
      }

      const videoRect = { x: 0, y: 0, w: vid.videoWidth, h: vid.videoHeight };
      shapesRef.current.filter(eligible).forEach((shape) => renderShape(ctx,
        mapShape(shape, ({ x, y }) => ({ x: x * vid.videoWidth, y: y * vid.videoHeight })),
        { zoomLevel: 1, video: vid, videoRect }));
      const pending = pendingAnglePoints();
      if (pending.length) {
        const radius = Math.max(4, vid.videoWidth / 180);
        ctx.fillStyle = color;
        pending.forEach((p) => {
          ctx.beginPath();
          ctx.arc(p.x * vid.videoWidth, p.y * vid.videoHeight, radius, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      return tempCanvas.toDataURL('image/jpeg', 0.9);
    });

    /**
     * Paint this pane exactly as it looks on screen (video + zoom/pan +
     * telestration) into an arbitrary rect of another
     * canvas. Used by the video-clip recorder to composite one or two panes
     * into a single frame without duplicating the draw logic.
     */
    const drawExportFrame = ((ctx, dest) => {
      const vid = videoRef.current;
      const container = containerRef.current;
      const overlay = canvasRef.current;
      if (!ctx || !vid || !container || !overlay) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (!cw || !ch) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(dest.x, dest.y, dest.w, dest.h);
      ctx.clip();
      ctx.translate(dest.x, dest.y);
      ctx.scale(dest.w / cw, dest.h / ch);

      const videoRect = computeVideoRect(vid, container);
      if (vid.videoWidth) {
        ctx.save();
        // Mirror the CSS transform on the <video>: translate(pan) then
        // scale(zoom) about the container centre.
        ctx.translate(panX, panY);
        ctx.translate(cw / 2, ch / 2);
        ctx.scale(zoomLevel, zoomLevel);
        ctx.translate(-cw / 2, -ch / 2);
        if (mirrored) { ctx.translate(cw, 0); ctx.scale(-1, 1); }
        try {
          ctx.drawImage(vid, videoRect.x, videoRect.y, videoRect.w, videoRect.h);
        } catch (e) {
          console.warn('drawExportFrame: drawImage failed', e.message);
        }
        ctx.restore();
      }

      // Overlay canvas is already sized to the container, so it maps 1:1.
      const mirrorAxis = mirrored ? cw / 2 : null;
      shapesRef.current.filter(eligible).forEach((shape) => renderShape(ctx, displayed(shape, videoRect), { zoomLevel: 1, video: vid, videoRect, mirrorAxis }));
      ctx.restore();
    });

    const snapshotDecodedFrame = (vid, time, frame, c) => {
      const sx = c.x * vid.videoWidth, sy = c.y * vid.videoHeight;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(c.w * vid.videoWidth));
      canvas.height = Math.max(1, Math.round(c.h * vid.videoHeight));
      const cctx = canvas.getContext('2d');
      // Stills of a mirrored pane come out flipped, matching the screen.
      if (mirrored) { cctx.translate(canvas.width, 0); cctx.scale(-1, 1); }
      cctx.drawImage(vid, sx, sy, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const place = ({ x, y }) => {
        const px = x * vid.videoWidth - sx;
        return { x: mirrored ? canvas.width - px : px, y: y * vid.videoHeight - sy };
      };
      return {
        canvas,
        shapes: shapesRef.current
          .filter((shape) => annotationVisible(shape, { time, frame, markers }))
          .map((shape) => mapShape(shape, place)),
        videoRect: { x: 0, y: 0, w: canvas.width, h: canvas.height },
      };
    };

    const captureFrameAtTime = useCallback(async (time) => {
      const original = videoRef.current;
      if (!original?.videoWidth) throw new Error('No decoded source loaded.');
      const token = src;
      const vid = await createExportVideo(src);
      try {
        const frame = await seekDecoded(vid, time);
        if (sourceRef.current !== token) throw new Error('Source replaced during capture.');
        // Capture only the zoomed-in region the user is looking at.
        return snapshotDecodedFrame(vid, time, frame, getViewCrop());
      } finally { releaseVideo(vid); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getViewCrop/snapshotDecodedFrame read current zoom/pan/mirror each render
    }, [src, markers, zoomLevel, panX, panY, mirrored]);

    const captureFramesAtTimes = useCallback(async (times, onFrameProgress) => {
      if (!times?.length) return [];
      if (times.every((t) => t == null)) {
        return times.map(() => {
          onFrameProgress?.();
          return null;
        });
      }
      const original = videoRef.current;
      if (!original?.videoWidth) throw new Error('No decoded source loaded.');
      const token = src;
      const crop = getViewCrop();
      const vid = await createExportVideo(src);
      try {
        const results = [];
        for (let i = 0; i < times.length; i++) {
          const time = times[i];
          if (time == null) {
            results.push(null);
            onFrameProgress?.();
            continue;
          }
          const frame = await seekDecoded(vid, time);
          if (sourceRef.current !== token) throw new Error('Source replaced during capture.');
          results.push(snapshotDecodedFrame(vid, time, frame, crop));
          onFrameProgress?.();
        }
        return results;
      } finally { releaseVideo(vid); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getViewCrop/snapshotDecodedFrame read current zoom/pan/mirror each render
    }, [src, markers, zoomLevel, panX, panY, mirrored]);

    // Agent stills. Crop is normalized to the whole video; grid labels use the
    // same coordinates draw_shape takes.
    const captureView = async ({ crop, maxWidth, grid, annotations = true } = {}) => {
      const vid = videoRef.current;
      if (!vid?.videoWidth) return null;
      const size = outputSize(crop, vid.videoWidth, vid.videoHeight, maxWidth);
      const canvas = document.createElement('canvas');
      canvas.width = size.width; canvas.height = size.height;
      try {
        drawAgentFrame(canvas.getContext('2d'), vid, {
          videoWidth: vid.videoWidth, videoHeight: vid.videoHeight, crop, grid,
          dest: { x: 0, y: 0, w: size.width, h: size.height },
          shapes: annotations ? shapesRef.current.filter(eligible) : [],
          pendingPoints: annotations ? pendingAnglePoints() : [], pendingColor: color,
        });
      } catch (e) {
        console.warn('Agent frame: drawImage failed', e.message);
        return null;
      }
      return { dataUrl: canvas.toDataURL('image/jpeg', 0.88), imageWidth: size.width, imageHeight: size.height };
    };

    // Contact sheet of several moments, decoded on a hidden copy of the video
    // so the visible pane and its playback position never move.
    const captureTimes = async (items, { crop, tileWidth = 320, columns, grid, annotations = true } = {}) => {
      const original = videoRef.current;
      if (!original?.videoWidth) throw new Error('No video loaded in this pane.');
      const token = src;
      const vid = await createExportVideo(src);
      try {
        const tile = outputSize(crop, vid.videoWidth, vid.videoHeight, tileWidth);
        const layout = sheetLayout(items.length, tile.width, tile.height, columns);
        const canvas = document.createElement('canvas');
        canvas.width = layout.width; canvas.height = layout.height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111111'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const tiles = [];
        for (let i = 0; i < items.length; i++) {
          const time = Math.min(Math.max(0, items[i].time), Math.max(0, vid.duration - 0.001));
          const frame = await seekDecoded(vid, time);
          if (sourceRef.current !== token) throw new Error('Source replaced during capture.');
          const decodedTime = Number.isFinite(frame?.mediaTime) ? frame.mediaTime : vid.currentTime;
          // Label by playhead time, the same count the scrubber and get_state use.
          const caption = items[i].caption(vid.currentTime, i + 1);
          drawAgentFrame(ctx, vid, {
            videoWidth: vid.videoWidth, videoHeight: vid.videoHeight, crop, grid, caption,
            dest: { x: layout.tiles[i].x, y: layout.tiles[i].y, w: tile.width, h: tile.height },
            shapes: annotations ? shapesRef.current.filter((shape) => annotationVisible(shape, { time: vid.currentTime, frame, markers })) : [],
          });
          tiles.push({ tile: i + 1, time: vid.currentTime, decodedTime });
        }
        return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), imageWidth: canvas.width, imageHeight: canvas.height, columns: layout.columns, rows: layout.rows, tiles };
      } finally { releaseVideo(vid); }
    };

    useImperativeHandle(
      ref,
      () => ({
        play: () => videoRef.current?.play().catch(() => { }),
        pause: () => videoRef.current?.pause(),
        seekRelative: (s) => {
          if (videoRef.current) {
            videoRef.current._swingstrSeekNonce = (videoRef.current._swingstrSeekNonce ?? 0) + 1;
            videoRef.current.currentTime = clampToTrim(videoRef.current.currentTime + s);
          }
        },
        // Move exactly n frames. Land 1 ms after the frame starts, so the
        // readout shows the frame's own start time and float rounding can't
        // drop the decoder onto the previous frame (1 ms < any frame at ≤240 fps).
        stepFrames: (n, fps) => {
          const video = videoRef.current;
          if (!video || !fps) return;
          const frame = Math.floor(video.currentTime * fps + 1e-3) + n;
          video._swingstrSeekNonce = (video._swingstrSeekNonce ?? 0) + 1;
          video.currentTime = clampToTrim(Math.max(0, frame / fps + 0.001));
        },
        seekSource: async (t, signal) => {
          const token = src;
          videoRef.current?.pause();
          const frame = await seekDecoded(videoRef.current, t, signal);
          if (sourceRef.current !== token) throw new Error('Source replaced during seek.');
          frameRef.current = frame;
          scheduleDraw();
          return { time: videoRef.current.currentTime, frame };
        },
        seekTo: (t) => {
          if (videoRef.current) { videoRef.current._swingstrSeekNonce = (videoRef.current._swingstrSeekNonce ?? 0) + 1; videoRef.current.currentTime = clampToTrim(t); }
        },
        setPlaybackRate: (r) => {
          if (videoRef.current) videoRef.current.playbackRate = r;
        },
        // Shapes are appended as they're drawn, so the last entry is the newest.
        undoShape: () => {
          if (!shapesRef.current.length) return false;
          const next = shapesRef.current.slice(0, -1);
          shapesRef.current = next;
          setShapes(next);
          setSelectedIndex(-1);
          draggingHandle.current = null;
          return true;
        },
        // Puts back drawings saved with a swing. They're stored in normalized
        // video coordinates, so they land in the same place at any pane size.
        // With append, they're added after the drawings already on the video.
        restoreShapes: (saved, { append = false } = {}) => {
          const added = (saved ?? []).map((shape) => ({ ...shape, id: shape.id ?? newId(), sourceId, coordinates: 'source', visibility: shape.visibility ?? { kind: 'all' } }));
          const next = append ? [...shapesRef.current, ...added] : added;
          shapesRef.current = next;
          setShapes(next);
          setSelectedIndex(-1);
          draggingHandle.current = null;
        },
        isMirrored: () => mirrored,
        setMirrored: (on) => setMirrored(Boolean(on)),
        toggleMirror: () => { if (src) setMirrored((on) => !on); },
        clearShapes: () => {
          shapesRef.current = [];
          setShapes([]);
          setSelectedIndex(-1);
          draggingHandle.current = null;
        },
        getSnapshot: takeSnapshot,
        captureView,
        captureTimes,
        captureFrameAtTime,
        captureFramesAtTimes,
        drawExportFrame,
        getPaneSize: () => ({
          w: containerRef.current?.clientWidth ?? 0,
          h: containerRef.current?.clientHeight ?? 0,
        }),
        // Raw element access for the clip recorder, which follows playback.
        getVideoElement: () => videoRef.current,
        // Read shapes via the ref so we don't rebind the imperative handle
        // every time the user finishes a stroke. (#8)
        getShapes: () => shapesRef.current.slice(),
        getControlState: () => {
          const video = videoRef.current;
          const container = containerRef.current;
          const rect = container && computeVideoRect(video, container);
          return {
            sourceId, generation: sourceId, src,
            frame: frameRef.current ?? { unsupported: true },
            frameMode: frameRef.current?.mediaTime != null ? 'decoded' : 'unsupported',
            hasVideo: Boolean(src),
            ready: Boolean(video?.readyState >= 2 && video.videoWidth),
            time: video?.currentTime ?? 0,
            duration: Number.isFinite(video?.duration) ? video.duration : 0,
            playing: Boolean(video && !video.paused),
            speed: video?.playbackRate ?? 1,
            width: video?.videoWidth ?? 0,
            height: video?.videoHeight ?? 0,
            viewCrop: getViewCrop(),
            // Display only: drawings and coordinates stay in the unflipped source.
            mirrored,
            drawings: rect ? shapesRef.current.map((shape, index) => ({ index, ...shape })) : [],
            pendingDrawing: pendingAnglePoints().length
              ? { type: 'angle', points: pendingAnglePoints(), needed: 3, coordinates: 'source' }
              : null,
          };
        },
        putControlShape: (args, defaults) => {
          const video = videoRef.current;
          const container = containerRef.current;
          if (!video?.videoWidth || !container) throw new Error('Load a video before drawing.');
          video.pause();
          const next = shapesRef.current.slice();
          const index = args.id ? next.findIndex((s) => s.id === args.id) : args.index ?? next.length;
          if (index < 0 || index > next.length || ((args.index != null || args.id) && index === next.length)) throw new Error('Drawing not found.');
          const previous = next[index];
          const geometry = shapeFromCommand(args, { x: 0, y: 0, w: 1, h: 1 }, { color: previous?.color ?? defaults.color, width: previous?.width ?? defaults.width });
          const visibility = args.visibility ?? previous?.visibility ?? { kind: 'all' };
          validateVisibility(visibility, video.duration, frameRef.current?.mediaTime != null);
          const shape = { ...previous, ...geometry, id: previous?.id ?? newId(), sourceId, coordinates: 'source', visibility, showAngleLabel: args.showAngleLabel ?? previous?.showAngleLabel ?? false };
          next[index] = shape; shapesRef.current = next; setShapes(next); setSelectedIndex(-1);
          return { index, ...shape };
        },
        removeDrawing: (id) => {
          const next = shapesRef.current.filter((s) => s.id !== id);
          if (next.length === shapesRef.current.length) throw new Error('Drawing not found.');
          shapesRef.current = next; setShapes(next); setSelectedIndex(-1); return { removed: id };
        },
        hasVideo: !!src,
        get currentTime() {
          return videoRef.current?.currentTime ?? 0;
        },
        get duration() {
          return videoRef.current?.duration ?? 0;
        },
      }),
    );

    useEffect(() => {
      if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    }, [playbackRate]);
    useEffect(() => {
      if (zoomLevel === 1.0) {
        setPanX(0);
        setPanY(0);
      }
    }, [zoomLevel]);

    const handleTimeUpdate = () => {
      const v = videoRef.current;
      if (v && isActive && onTimeUpdate) onTimeUpdate(v.currentTime, v.duration);
      scheduleDraw();
    };
    const handleLoadedMetadata = () => {
      const v = videoRef.current;
      if (v && isActive && onTimeUpdate) onTimeUpdate(v.currentTime, v.duration);
      scheduleDraw();
    };
    // The video can start or stop without the play button being involved —
    // clicking the frame with a drawing tool pauses it, for one. Report the
    // element's actual state so the toolbar icon and the spacebar stay in step
    // with what's on screen instead of drifting one press out of sync.
    const handlePlayStateChange = () => {
      const v = videoRef.current;
      if (v && isActive && onPlayStateChange) onPlayStateChange(!v.paused);
      scheduleDraw();
    };

    const draw = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      const vid = videoRef.current;
      if (!canvas || !container) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (!cw || !ch) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const targetW = Math.round(cw * dpr);
      const targetH = Math.round(ch * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const videoRect = computeVideoRect(vid, container);

      ctx.save();
      const centerX = cw / 2;
      const centerY = ch / 2;
      ctx.translate(panX, panY);
      ctx.translate(centerX, centerY);
      ctx.scale(zoomLevel, zoomLevel);
      ctx.translate(-centerX, -centerY);

      const mirrorAxis = mirrored ? centerX : null;
      shapes.filter(eligible).forEach((shape) =>
        renderShape(ctx, displayed(shape, videoRect), {
          zoomLevel,
          video: vid,
          videoRect,
          mirrorAxis,
        })
      );
      if (currentShape) {
        renderShape(ctx, currentShape, {
          zoomLevel,
          video: vid,
          videoRect,
          mirrorAxis,
        });
      }
      if (tool === 'angle' && points.length > 0) {
        ctx.fillStyle = color;
        points.forEach((p) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 / zoomLevel, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      if (selectedIndex >= 0 && selectedIndex < shapes.length && eligible(shapes[selectedIndex])) {
        const sel = displayed(shapes[selectedIndex], videoRect);
        const handles = getHandlesForShape(sel, zoomLevel);
        ctx.fillStyle = 'rgba(99, 102, 241, 0.9)';
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2 / zoomLevel;
        handles.forEach((h) => {
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
      ctx.restore();
    };

    useLayoutEffect(() => {
      drawRef.current = draw;
    });

    useEffect(() => {
      scheduleDraw();
    }, [
      scheduleDraw,
      shapes,
      currentShape,
      points,
      selectedIndex,
      panX,
      panY,
      zoomLevel,
      mirrored,
      tool,
      color,
      markers,
      src,
      lineWidth,
    ]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return undefined;
      const observer = new ResizeObserver(scheduleDraw);
      observer.observe(container);
      return () => {
        observer.disconnect();
        if (rafIdRef.current) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
      };
    }, [scheduleDraw]);

    // iPhone Safari treats a finger drag on the video as a text-selection or
    // page-drag gesture and never hands it to the drawing tools. Only a
    // non-passive native touch listener can veto that (React's are passive).
    // Buttons and the upload picker still need their taps, so skip those.
    useEffect(() => {
      const surface = surfaceRef.current;
      if (!surface || !src) return;
      const block = (e) => {
        if (!e.target.closest('button, label, input, a')) e.preventDefault();
      };
      surface.addEventListener('touchstart', block, { passive: false });
      surface.addEventListener('touchmove', block, { passive: false });
      return () => {
        surface.removeEventListener('touchstart', block);
        surface.removeEventListener('touchmove', block);
      };
    }, [src]);

    const getEventCoords = (e) => {
      if (e.touches?.[0]) {
        return { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
      }
      if (e.changedTouches?.[0]) {
        return { clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY };
      }
      return { clientX: e.clientX, clientY: e.clientY };
    };

    const getPos = (e) => {
      const rect = canvasRef.current.getBoundingClientRect();
      const { clientX, clientY } = getEventCoords(e);
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      return {
        x: (x - panX - centerX) / zoomLevel + centerX,
        y: (y - panY - centerY) / zoomLevel + centerY,
      };
    };

    const handlePointerDown = (e) => {
      if (e.pointerType === 'touch') {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      onActivate();
      if (!src) return;
      if (tool === 'move') {
        // The pointer reselects a placed drawing so its endpoints can be moved
        // again (Mitchell, 2026-11-06). Empty space deselects, and pans when zoomed.
        const pos = getPos(e);
        const shown = shapes.map((s) => eligible(s) ? displayed(s) : { type: 'hidden' });
        const handleId = selectedIndex >= 0 && selectedIndex < shapes.length && eligible(shapes[selectedIndex])
          ? hitTestHandle(pos, shown[selectedIndex], zoomLevel)
          : null;
        if (handleId) {
          onUserPause?.();
          draggingHandle.current = { shapeIndex: selectedIndex, handleId };
          if (videoRef.current) videoRef.current.pause();
          return;
        }
        const idx = findShapeAtPos(pos, shown, zoomLevel);
        setSelectedIndex(idx);
        if (idx >= 0) {
          onUserPause?.();
          if (videoRef.current) videoRef.current.pause();
          return;
        }
        if (zoomLevel > 1.0) {
          isPanning.current = true;
          const { clientX, clientY } = getEventCoords(e);
          lastPointerPos.current = { x: clientX, y: clientY };
        }
        return;
      }
      onUserPause?.();
      const pos = getPos(e);
      if (selectedIndex >= 0 && selectedIndex < shapes.length && eligible(shapes[selectedIndex])) {
        const handleId = hitTestHandle(pos, displayed(shapes[selectedIndex]), zoomLevel);
        if (handleId) {
          draggingHandle.current = { shapeIndex: selectedIndex, handleId };
          if (videoRef.current) videoRef.current.pause();
          return;
        }
        const idx = findShapeAtPos(pos, shapes.map((s) => eligible(s) ? displayed(s) : { type: 'hidden' }), zoomLevel);
        if (idx >= 0) {
          setSelectedIndex(idx);
          return;
        }
        // Stamps place immediately; other drawing tools deselect first.
        setSelectedIndex(-1);
        if (!tool.startsWith('emoji:')) return;
      }
      if (tool === 'select') {
        const idx = findShapeAtPos(pos, shapes.map((s) => eligible(s) ? displayed(s) : { type: 'hidden' }), zoomLevel);
        setSelectedIndex(idx);
        return;
      }
      try { validateVisibility(currentVisibility(), videoRef.current.duration, frameRef.current?.mediaTime != null); setScopeError(''); } catch (error) { setScopeError(error.message); return; }
      if (videoRef.current) videoRef.current.pause();
      if (tool.startsWith('emoji:')) {
        const halfSize = 24 / zoomLevel;
        const shape = canonical({
          ...metadata(),
          type: 'emoji',
          emoji: tool.slice(6),
          start: { x: pos.x - halfSize, y: pos.y - halfSize },
          end: { x: pos.x + halfSize, y: pos.y + halfSize },
          color,
          width: lineWidth,
        });
        setShapes((prev) => {
          const next = [...prev, shape];
          setSelectedIndex(next.length - 1);
          return next;
        });
        return;
      }
      if (tool === 'angle') {
        const newPoints = [...points, pos];
        setPoints(newPoints);
        if (newPoints.length === 3) {
          const newShape = {
            ...metadata(),
            type: 'angle',
            p1: newPoints[0],
            p2: newPoints[1],
            p3: newPoints[2],
            color,
            width: lineWidth,
          };
          setShapes((prev) => {
            const next = [...prev, canonical(newShape)];
            setSelectedIndex(next.length - 1);
            return next;
          });
          setPoints([]);
        }
        return;
      }
      setIsDrawing(true);
      if (tool === 'free') {
        // Accumulate points in a ref to avoid an O(n) state rebuild per
        // pointermove; we'll commit to React state on pointerup. (#22)
        livePointsRef.current = [pos];
        setCurrentShape({
          ...metadata(),
          type: 'free',
          points: livePointsRef.current,
          color,
          width: lineWidth,
        });
      } else {
        setCurrentShape({
          ...metadata(),
          type: tool,
          start: pos,
          end: pos,
          color,
          width: lineWidth,
        });
      }
    };

    const handlePointerMove = (e) => {
      if (e.pointerType === 'touch') e.preventDefault();
      if (isPanning.current) {
        const { clientX, clientY } = getEventCoords(e);
        const dx = (e.movementX != null ? e.movementX : clientX - lastPointerPos.current.x);
        const dy = (e.movementY != null ? e.movementY : clientY - lastPointerPos.current.y);
        lastPointerPos.current = { x: clientX, y: clientY };
        setPanX((prev) => prev + dx);
        setPanY((prev) => prev + dy);
        return;
      }
      const dh = draggingHandle.current;
      if (dh !== null) {
        const pos = getPos(e);
        setShapes((prev) => {
          const next = [...prev];
          const shape = next[dh.shapeIndex];
          if (shape) {
            next[dh.shapeIndex] = canonical(updateShapeWithHandle(displayed(shape), dh.handleId, pos));
          }
          return next;
        });
        return;
      }
      if (!isDrawing) return;
      const pos = getPos(e);
      if (tool === 'free') {
        // Mutate the live points ref directly; the shared `currentShape`
        // already holds a reference to this array, so scheduling a canvas
        // redraw paints the latest points without triggering a React render.
        livePointsRef.current?.push(pos);
        scheduleDraw();
      } else if (tool === 'vline') {
        // Locked to the starting x, so only the height follows the pointer.
        setCurrentShape((prev) => ({ ...prev, end: { x: prev.start.x, y: pos.y } }));
      } else {
        setCurrentShape((prev) => ({ ...prev, end: pos }));
      }
    };

    const handlePointerUp = () => {
      isPanning.current = false;
      if (draggingHandle.current !== null) {
        draggingHandle.current = null;
        return;
      }
      if (!isDrawing) return;
      setIsDrawing(false);
      if (currentShape) {
        // Snapshot the live points into an immutable array so further edits
        // (or the ref being reused for a later stroke) don't mutate stored
        // shapes.
        const committed = currentShape.type === 'free' && livePointsRef.current
          ? { ...currentShape, points: livePointsRef.current.slice() }
          : currentShape;
        setShapes((prev) => {
          const next = [...prev, canonical(committed)];
          setSelectedIndex(next.length - 1);
          return next;
        });
        setCurrentShape(null);
        livePointsRef.current = null;
      }
    };

    // Drag-and-drop a video file straight onto this pane. Reuses the same
    // upload path as the file picker, so a drop behaves exactly like choosing it.
    const isFileDrag = (e) => e.dataTransfer?.types?.includes('Files');

    const handleDragOver = (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    };

    const handleDragLeave = (e) => {
      // Ignore leave events fired when moving between child elements.
      if (e.currentTarget.contains(e.relatedTarget)) return;
      setIsDragOver(false);
    };

    const handleDrop = (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      setIsDragOver(false);
      const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('video/'));
      if (!file) {
        console.warn('Dropped file is not a video:', e.dataTransfer.files[0]?.name);
        return;
      }
      onActivate?.();
      onUpload({ target: { files: [file] } });
    };

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full flex flex-col items-center justify-center overflow-hidden bg-black ${isActive ? 'ring-2 ring-purple-500 z-10' : 'border-r border-gray-800'
          }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {scopeError && <p role="alert" className="absolute top-20 left-3 z-50 text-red-300 bg-gray-900 p-2">{scopeError}</p>}
        {isDragOver && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center bg-purple-500/20 border-4 border-dashed border-purple-400 pointer-events-none">
            <p className="text-lg font-medium text-white">Drop video here</p>
          </div>
        )}
        <div
          ref={surfaceRef}
          className="relative flex-1 w-full h-full overflow-hidden cursor-crosshair select-none"
          style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          // A captured finger never really leaves, but iPhone Safari reports a
          // leave as soon as the drag starts, which ended every stroke at its
          // first point. Fingers finish on pointerup/cancel instead.
          onPointerLeave={(e) => { if (e.pointerType !== 'touch') handlePointerUp(); }}
          onPointerCancel={handlePointerUp}
        >
          {!src && (
            <div className="w-full h-full flex flex-col items-center justify-center text-gray-500 gap-4">
              <label className="cursor-pointer hover:text-purple-400 transition-colors flex flex-col items-center">
                <Upload size={48} className="mb-2 opacity-50" />
                <p className="text-lg font-medium">Upload File</p>
                <p className="text-sm opacity-60">or drag a video here</p>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={onUpload}
                />
              </label>
              <div className="flex items-center gap-2 text-sm opacity-50">
                <span>or</span>
              </div>
              <button
                onClick={onUrlUpload}
                className="flex items-center gap-2 hover:text-purple-400 transition-colors"
              >
                <Globe size={24} />
                <span className="font-medium">Load from URL</span>
              </button>
              {isSignedIn && onDriveUpload && (
                <>
                  <div className="flex items-center gap-2 text-sm opacity-50">
                    <span>or</span>
                  </div>
                  <button
                    onClick={onDriveUpload}
                    className="flex items-center gap-2 hover:text-purple-400 transition-colors"
                  >
                    <HardDrive size={24} />
                    <span className="font-medium">Browse Google Drive</span>
                  </button>
                </>
              )}
            </div>
          )}
          {src && (
            <>
              <video
                ref={videoRef}
                src={src}
                crossOrigin="anonymous"
                style={{
                  transform: `translate(${panX}px, ${panY}px) scale(${zoomLevel})${mirrored ? ' scaleX(-1)' : ''}`,
                }}
                className="w-full h-full object-contain pointer-events-none"
                playsInline
                loop={!comparisonOwned}
                muted
                onTimeUpdate={handleTimeUpdate}
                onLoadedMetadata={handleLoadedMetadata}
                onLoadedData={scheduleDraw}
                onSeeked={scheduleDraw}
                onPlay={handlePlayStateChange}
                onPause={handlePlayStateChange}
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
              />
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setMirrored((on) => !on);
                }}
                className={`mirror-toggle absolute top-16 right-4 z-50 h-9 flex items-center gap-1.5 px-2.5 rounded-full text-xs font-semibold transition-colors ${mirrored ? 'bg-purple-600 text-white border border-purple-300/50' : 'bg-black/50 hover:bg-black/70 text-white'}`}
                title={mirrored ? 'Mirrored for viewing — click to show as filmed (M)' : 'Mirror left/right for viewing (M)'}
                aria-label="Mirror video"
                aria-pressed={mirrored}
              >
                <FlipHorizontal2 size={18} />
                {mirrored && <span>Mirrored</span>}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onClear();
                }}
                className="absolute top-4 right-4 z-50 p-2 bg-black/50 hover:bg-red-600 text-white rounded-full transition-colors"
                title="Clear Video"
                aria-label="Clear video"
              >
                <X size={20} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  }
);

VideoCanvas.displayName = 'VideoCanvas';

export default React.memo(VideoCanvas);
