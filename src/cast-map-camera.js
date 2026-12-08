// LJ-R61B-CAST-CAMERA: avatar overlays read the screen transform without scheduling a map paint.
export function createCameraFrames(onFrame) {
  let last = null;
  return {
    get: () => last,
    publish(key, offsetX, offsetY, scaleX, scaleY, width, height) {
      if (last && last.key === key && last.offsetX === offsetX && last.offsetY === offsetY &&
          last.scaleX === scaleX && last.scaleY === scaleY && last.width === width && last.height === height) return;
      last = Object.freeze({key, offsetX, offsetY, scaleX, scaleY, width, height});
      onFrame?.(last);
    }
  };
}

export function projectToCamera(point, frame) {
  if (!point || !frame) return null;
  const x = point[0] * frame.scaleX + frame.offsetX;
  const y = point[1] * frame.scaleY + frame.offsetY;
  return {x, y, visible:x >= 0 && x <= frame.width && y >= 0 && y <= frame.height};
}

// Points and center use the renderer's unscaled plane. The frame is the unobscured map rectangle.
export function fitCastCamera(points, width, height, getFrame, singleScale, maxScale) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x,y] of points) {
    left = Math.min(left,x); right = Math.max(right,x);
    top = Math.min(top,y); bottom = Math.max(bottom,y);
  }
  const spanX = right-left, spanY = bottom-top;
  const safe = getFrame?.(Math.max(1,spanX), Math.max(1,spanY), width, height) ||
    {x:width/2, y:height/2, width, height};
  if (!(safe.width > 0 && safe.height > 0)) return null;
  const sidePad = Math.min(40, safe.width * .18), verticalPad = Math.min(48, safe.height * .2);
  const scale = Math.min(maxScale, spanX || spanY
    ? Math.min(spanX ? (safe.width-2*sidePad)/spanX : Infinity, spanY ? (safe.height-2*verticalPad)/spanY : Infinity)
    : singleScale);
  return {scale, center:[(left+right)/2+(width/2-safe.x)/scale, (top+bottom)/2+(height/2-safe.y)/scale]};
}

export function createCastFlights(requestFrame, cancelFrame) {
  let serial = 0, stop = null;
  function cancel() {
    ++serial;
    stop?.();
  }
  return {
    cancel,
    begin(isCurrent) {
      cancel();
      const ticket = serial;
      return () => ticket === serial && isCurrent();
    },
    move(from, to, animate, current, apply) {
      if (!current()) return Promise.resolve(false);
      if (!animate || from.scale === to.scale && from.center.every((v,i) => v === to.center[i])) {
        apply(to);
        return Promise.resolve(true);
      }
      return new Promise(resolve => {
        let started, frame;
        stop = () => { cancelFrame(frame); stop = null; resolve(false); };
        function step(time) {
          if (!current()) { stop(); return; }
          time = Number.isFinite(time) ? time : performance.now();
          started ??= time;
          const progress = Math.min(1,(time-started)/200), t = 1-(1-progress)**3;
          if (progress >= 1) { stop = null; apply(to); resolve(true); return; }
          apply({center:from.center.map((v,i) => v+(to.center[i]-v)*t), scale:from.scale*(to.scale/from.scale)**t});
          frame = requestFrame(step);
        }
        frame = requestFrame(step);
      });
    }
  };
}
