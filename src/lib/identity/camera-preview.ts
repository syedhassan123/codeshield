import { classifyCameraError } from "@/lib/camera/browser";
import { IDENTITY_COPY } from "@/lib/identity/constants";

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
};

export function identityCameraMessage(error: unknown) {
  if (error instanceof Error && error.message === "CAMERA_STARTING") {
    return IDENTITY_COPY.cameraStarting;
  }
  if (error instanceof Error && error.message === "CAMERA_FRAME_UNAVAILABLE") {
    return IDENTITY_COPY.cameraFrame;
  }
  return classifyCameraError(error).message;
}

export async function openIdentityPreviewStream() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support camera access.");
  }
  const attempts: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        facingMode: { ideal: "user" },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    },
    { audio: false, video: true },
  ];
  let lastError: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
      const name =
        error && typeof error === "object" && "name" in error
          ? String((error as { name?: string }).name)
          : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        throw error;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Camera could not be started. Please try again.");
}

export function livePreviewProblem(
  video: HTMLVideoElement | null,
  stream: MediaStream | null,
) {
  const track = stream?.getVideoTracks()[0];
  if (!video || !track || track.readyState !== "live" || !track.enabled) {
    return IDENTITY_COPY.cameraStarting;
  }
  if (
    video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
    video.videoWidth < 2 ||
    video.videoHeight < 2
  ) {
    return IDENTITY_COPY.cameraStarting;
  }
  return null;
}

export function waitForPresentedFrame(video: HTMLVideoElement, stream: MediaStream) {
  return new Promise<void>((resolve, reject) => {
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState === "ended") {
      reject(new Error("CAMERA_FRAME_UNAVAILABLE"));
      return;
    }

    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onSignal);
      video.removeEventListener("canplay", onSignal);
      track.removeEventListener("unmute", onSignal);
      if (error) reject(error);
      else resolve();
    };

    const usable = () => livePreviewProblem(video, stream) === null;

    const succeedFromFrame = () => {
      if (usable()) finish();
    };

    const onSignal = () => {
      if (!usable()) return;
      const frameVideo = video as VideoWithFrameCallback;
      if (typeof frameVideo.requestVideoFrameCallback === "function") {
        frameVideo.requestVideoFrameCallback(() => succeedFromFrame());
        return;
      }
      finish();
    };

    const timer = setTimeout(() => finish(new Error("CAMERA_STARTING")), 8000);
    video.addEventListener("loadedmetadata", onSignal);
    video.addEventListener("canplay", onSignal);
    track.addEventListener("unmute", onSignal);

    video.muted = true;
    video.playsInline = true;
    video.play().then(onSignal).catch((error: unknown) => {
      finish(error instanceof Error ? error : new Error("CAMERA_FRAME_UNAVAILABLE"));
    });
    onSignal();
  });
}
