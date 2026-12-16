"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  enrollStudentIdentityAction,
  verifyStudentIdentityAction,
} from "@/lib/actions/identity";
import {
  IdentityNotice,
  IdentityPhotoPicker,
} from "@/components/identity/identity-photo-picker";
import {
  isGetUserMediaSupported,
  stopMediaStream,
} from "@/lib/camera/browser";
import {
  identityCameraMessage,
  livePreviewProblem,
  openIdentityPreviewStream,
  waitForPresentedFrame,
} from "@/lib/identity/camera-preview";
import { IDENTITY_COPY } from "@/lib/identity/constants";
import {
  isUnpaintedCameraSample,
  maxChannelInRgba,
} from "@/lib/identity/preview-frame";
import { Button } from "@/components/ui/button";

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function IdentityGate({
  assessmentId,
  initiallyEnrolled,
  externalError = "",
  onVerified,
  onCancel,
}: {
  assessmentId: string;
  initiallyEnrolled: boolean;
  externalError?: string;
  onVerified: (deviceId?: string) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const [enrolled, setEnrolled] = useState(initiallyEnrolled);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraEpoch, setCameraEpoch] = useState(0);
  const [error, setError] = useState(externalError);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (externalError) setError(externalError);
  }, [externalError]);

  useEffect(() => {
    if (!enrolled) return;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    let active = true;
    let owned: MediaStream | null = null;
    setReady(false);
    setStarting(true);

    const stale = () => !active || generation !== generationRef.current;

    void (async () => {
      try {
        if (!isGetUserMediaSupported()) {
          throw new Error("This browser does not support camera access.");
        }
        const stream = await openIdentityPreviewStream();
        if (stale()) {
          stopMediaStream(stream);
          return;
        }
        owned = stream;
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          throw new Error("CAMERA_FRAME_UNAVAILABLE");
        }
        video.srcObject = stream;
        await waitForPresentedFrame(video, stream);
        if (stale()) return;
        setError("");
        setStarting(false);
        setReady(true);
      } catch (err) {
        if (stale()) return;
        stopMediaStream(owned);
        if (streamRef.current === owned) streamRef.current = null;
        setReady(false);
        setStarting(false);
        setError(identityCameraMessage(err));
      }
    })();

    return () => {
      active = false;
      stopMediaStream(owned);
      if (streamRef.current === owned) streamRef.current = null;
      const video = videoRef.current;
      if (video && owned && video.srcObject === owned) {
        video.srcObject = null;
      }
    };
  }, [enrolled, cameraEpoch]);

  const enroll = () => {
    if (!consent) {
      setError(
        "Please confirm that your photo may be used for pre-exam identity verification.",
      );
      return;
    }
    if (!file) {
      setError("A profile photo is required.");
      return;
    }
    setError("");
    startTransition(async () => {
      const imageBase64 = await fileToBase64(file);
      const result = await enrollStudentIdentityAction({
        imageBase64,
        consent: true,
      });
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      setEnrolled(true);
      setError("");
    });
  };

  const restartCamera = () => {
    setError("");
    setReady(false);
    setCameraEpoch((epoch) => epoch + 1);
  };

  const verify = () => {
    const video = videoRef.current;
    const stream = streamRef.current;
    const previewProblem = livePreviewProblem(video, stream);
    if (previewProblem || !video || !stream) {
      setReady(false);
      setError(previewProblem ?? IDENTITY_COPY.cameraStarting);
      return;
    }
    setError("");
    startTransition(async () => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width < 2 || height < 2) {
        setReady(false);
        setError(IDENTITY_COPY.cameraStarting);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        setError(IDENTITY_COPY.cameraFrame);
        return;
      }
      context.drawImage(video, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      if (isUnpaintedCameraSample(maxChannelInRgba(pixels.data))) {
        setError(IDENTITY_COPY.cameraFrame);
        return;
      }
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.9);
      });
      if (!blob) {
        setError(IDENTITY_COPY.cameraFrame);
        return;
      }
      const imageBase64 = await fileToBase64(
        new File([blob], "live-face.jpg", { type: "image/jpeg" }),
      );
      const result = await verifyStudentIdentityAction({
        assessmentId,
        imageBase64,
      });
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      const deviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
      stopMediaStream(stream);
      if (streamRef.current === stream) streamRef.current = null;
      if (video.srcObject === stream) video.srcObject = null;
      onVerified(deviceId);
    });
  };

  if (!enrolled) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="font-display font-bold text-xl">Profile photo required</h2>
          <p className="text-sm text-muted-foreground mt-1">
            This account does not have an identity photo yet. Add one clear
            photo of only your face, then continue to the live check.
          </p>
        </div>
        <IdentityNotice />
        <IdentityPhotoPicker onFile={setFile} />
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            className="mt-0.5 rounded border-border"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          <span>
            I understand this photo is used for pre-exam identity verification.
          </span>
        </label>
        {error && (
          <p className="text-sm font-semibold text-danger bg-danger-soft px-3 py-2 rounded-lg">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" className="flex-1" disabled={pending} onClick={enroll}>
            {pending ? "Checking photo…" : "Save photo"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display font-bold text-xl">Verify your identity</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Look at the camera. We compare this live image with the profile photo
          on your account before the assessment starts. This does not change
          head, eye, or recording checks after the exam begins.
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-black aspect-video">
        <video
          ref={videoRef}
          className="h-full w-full object-cover"
          muted
          playsInline
          autoPlay
        />
      </div>
      {ready && (
        <p className="text-sm font-semibold text-success">Camera ready</p>
      )}
      {starting && !ready && (
        <p className="text-sm font-semibold text-muted-foreground">Starting camera…</p>
      )}
      {error && (
        <div className="text-sm font-semibold text-danger bg-danger-soft px-3 py-2 rounded-lg space-y-1">
          <p>{error}</p>
          <p className="font-medium">
            You can retry. A failed check does not suspend your account. Contact
            an administrator if you cannot continue.
          </p>
        </div>
      )}
      <div className="flex gap-3">
        <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          className="flex-1"
          disabled={pending || (!ready && !error)}
          onClick={() => {
            if (!ready) {
              restartCamera();
              return;
            }
            verify();
          }}
        >
          {pending
            ? "Checking…"
            : !ready
              ? "Try again"
              : error
                ? "Try again"
                : "Verify and continue"}
        </Button>
      </div>
    </div>
  );
}
