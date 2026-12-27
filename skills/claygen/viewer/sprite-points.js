// Where a point seen through the sprite camera lands in a frame. Plain math, so the tests can check it.
// view: the point's [x, y] in the camera's view; box: the camera's left, right, top and bottom; frame: [W, H].
export const pixelOf = ([x, y], { left, right, top, bottom }, [W, H]) => [(x - left) / (right - left) * W, (top - y) / (top - bottom) * H];
// A point in whole pixels from the anchor: +x to the right, +y down, as in the frame.
export const fromAnchor = (p, anchor) => [Math.round(p[0] - anchor[0]), Math.round(p[1] - anchor[1])];
// The box round what a picture shows, [x0, y0, x1, y1] in pixels (x1 and y1 just past the last one, so
// x1 - x0 is its width), or null when nothing shows. A pixel counts from half solid up: the model's edge as
// the eye sees it, and never the soft contact shadow (a third solid at most).
export const opaqueBox = (data, W, H, from = 128) => {
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] >= from) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return x1 ? [x0, y0, x1, y1] : null;
};
// The box round both (either may be null).
export const bothBoxes = (a, b) => (a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a || b || null);
