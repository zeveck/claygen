// Where a point seen through the sprite camera lands in a frame. Plain math, so the tests can check it.
// view: the point's [x, y] in the camera's view; box: the camera's left, right, top and bottom; frame: [W, H].
export const pixelOf = ([x, y], { left, right, top, bottom }, [W, H]) => [(x - left) / (right - left) * W, (top - y) / (top - bottom) * H];
// A point in whole pixels from the anchor: +x to the right, +y down, as in the frame.
export const fromAnchor = (p, anchor) => [Math.round(p[0] - anchor[0]), Math.round(p[1] - anchor[1])];
