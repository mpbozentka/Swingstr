/**
 * Shared shape rendering for live canvas and snapshot export.
 * Options: { zoomLevel, video?, videoRect?, mirrorAxis? } — videoRect used for
 * blur drawImage. mirrorAxis is the x the video is flipped about when the pane
 * is mirrored, so the blur shows the same flipped picture as the screen.
 */

export function calculateAngle(p1, p2, p3) {
  const angle1 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
  const angle2 = Math.atan2(p3.y - p1.y, p3.x - p1.x);
  let angle = (angle2 - angle1) * (180 / Math.PI);
  if (angle < 0) angle += 360;
  if (angle > 180) angle = 360 - angle;
  return Math.round(angle);
}

export function renderShape(ctx, shape, { zoomLevel, video, videoRect, mirrorAxis = null, blurPx = 12 }) {
  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = shape.width / zoomLevel;
  ctx.beginPath();

  switch (shape.type) {
    case 'line':
    case 'vline':
      ctx.moveTo(shape.start.x, shape.start.y);
      ctx.lineTo(shape.end.x, shape.end.y);
      ctx.stroke();
      break;
    case 'emoji': {
      const size = Math.min(Math.abs(shape.end.x - shape.start.x), Math.abs(shape.end.y - shape.start.y));
      if (size > 0) {
        ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(shape.emoji, (shape.start.x + shape.end.x) / 2, (shape.start.y + shape.end.y) / 2);
      }
      break;
    }
    case 'rect':
      ctx.strokeRect(
        shape.start.x,
        shape.start.y,
        shape.end.x - shape.start.x,
        shape.end.y - shape.start.y
      );
      break;
    case 'circle': {
      const r = Math.sqrt(
        Math.pow(shape.end.x - shape.start.x, 2) +
        Math.pow(shape.end.y - shape.start.y, 2)
      );
      ctx.beginPath();
      ctx.arc(shape.start.x, shape.start.y, r, 0, 2 * Math.PI);
      ctx.stroke();
      break;
    }
    case 'blur': {
      const cX = (shape.start.x + shape.end.x) / 2;
      const cY = (shape.start.y + shape.end.y) / 2;
      const rX = Math.abs(shape.end.x - shape.start.x) / 2;
      const rY = Math.abs(shape.end.y - shape.start.y) / 2;
      ctx.beginPath();
      ctx.ellipse(cX, cY, rX, rY, 0, 0, 2 * Math.PI);
      ctx.clip();
      if (video && videoRect && videoRect.w > 0 && videoRect.h > 0 && rX > 0 && rY > 0) {
        ctx.save();
        ctx.filter = `blur(${blurPx}px)`;
        try {
          if (mirrorAxis != null) {
            ctx.translate(2 * mirrorAxis, 0);
            ctx.scale(-1, 1);
          }
          const srcW = video.videoWidth || video.width || 0;
          const srcH = video.videoHeight || video.height || 0;
          if (srcW > 0 && srcH > 0) {
            const pad = Math.ceil(blurPx * 3);
            const drawCX = mirrorAxis != null ? 2 * mirrorAxis - cX : cX;
            const scaleX = srcW / videoRect.w;
            const scaleY = srcH / videoRect.h;
            const sx0 = Math.max(0, Math.min(srcW, Math.floor((drawCX - rX - pad - videoRect.x) * scaleX)));
            const sy0 = Math.max(0, Math.min(srcH, Math.floor((cY - rY - pad - videoRect.y) * scaleY)));
            const sx1 = Math.max(0, Math.min(srcW, Math.ceil((drawCX + rX + pad - videoRect.x) * scaleX)));
            const sy1 = Math.max(0, Math.min(srcH, Math.ceil((cY + rY + pad - videoRect.y) * scaleY)));
            const sw = sx1 - sx0;
            const sh = sy1 - sy0;
            if (sw > 0 && sh > 0) {
              ctx.drawImage(
                video,
                sx0,
                sy0,
                sw,
                sh,
                videoRect.x + sx0 / scaleX,
                videoRect.y + sy0 / scaleY,
                sw / scaleX,
                sh / scaleY
              );
            }
          } else {
            ctx.drawImage(
              video,
              videoRect.x,
              videoRect.y,
              videoRect.w,
              videoRect.h
            );
          }
        } catch (e) {
          console.warn('Blur drawImage failed (e.g. CORS):', e.message);
        } finally {
          ctx.restore();
        }
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = 1 / zoomLevel;
      ctx.stroke();
      break;
    }
    case 'free':
      if (shape.points?.length > 0) {
        ctx.moveTo(shape.points[0].x, shape.points[0].y);
        shape.points.forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.stroke();
      }
      break;
    case 'angle':
      ctx.fillStyle = shape.color;
      ctx.beginPath();
      ctx.arc(shape.p1.x, shape.p1.y, 4 / zoomLevel, 0, Math.PI * 2);
      ctx.fill();
      if (shape.p2) {
        ctx.moveTo(shape.p1.x, shape.p1.y);
        ctx.lineTo(shape.p2.x, shape.p2.y);
      }
      if (shape.p3) {
        ctx.moveTo(shape.p1.x, shape.p1.y);
        ctx.lineTo(shape.p3.x, shape.p3.y);
      }
      ctx.stroke();
      if (shape.showAngleLabel === true && shape.p2 && shape.p3) {
        const ang = calculateAngle(shape.p1, shape.p2, shape.p3);
        ctx.font = `bold ${14 / zoomLevel}px sans-serif`;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillText(`${ang}°`, shape.p1.x + 10, shape.p1.y + 20);
      }
      break;
    default:
      break;
  }

  ctx.restore();
}
