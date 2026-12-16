/**
 * Reject only an unpainted camera buffer.
 * This is not a face-quality score and is not a match threshold.
 */
export const UNPAINTED_FRAME_MAX_CHANNEL = 8;

export function isUnpaintedCameraSample(maxChannel: number) {
  return !Number.isFinite(maxChannel) || maxChannel < UNPAINTED_FRAME_MAX_CHANNEL;
}

export function maxChannelInRgba(
  data: ArrayLike<number>,
  pixelStride = 16,
) {
  let max = 0;
  const step = Math.max(1, pixelStride) * 4;
  for (let index = 0; index < data.length; index += step) {
    const value = Math.max(
      data[index] ?? 0,
      data[index + 1] ?? 0,
      data[index + 2] ?? 0,
    );
    if (value > max) max = value;
    if (max >= UNPAINTED_FRAME_MAX_CHANNEL) return max;
  }
  return max;
}
