"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, Upload } from "lucide-react";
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

const MAX_BYTES = 5 * 1024 * 1024;

export function IdentityNotice() {
  return (
    <p className="text-xs text-muted-foreground leading-relaxed">
      This photo is used only to verify that you are the student starting an
      assessment. It is stored privately and is not used to infer age, gender,
      or any other personal attribute.
    </p>
  );
}

function sniffImageKind(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg" as const;
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png" as const;
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp" as const;
  }
  return null;
}

export function IdentityPhotoPicker({
  inputName,
  onFile,
}: {
  inputName?: string;
  onFile?: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const assigningRef = useRef(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState("");

  const stopCamera = () => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraReady(false);
  };

  useEffect(() => {
    return () => {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [photo]);

  useEffect(() => {
    if (!cameraOpen) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    let cancelled = false;
    video.srcObject = stream;
    void waitForPresentedFrame(video, stream)
      .then(() => {
        if (!cancelled) {
          setCameraReady(true);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCameraReady(false);
        setError(identityCameraMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [cameraOpen]);

  const rememberFile = (file: File) => {
    const input = inputRef.current;
    if (input) {
      assigningRef.current = true;
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      assigningRef.current = false;
    }
    setPhoto(file);
    setError("");
    onFile?.(file);
  };

  const acceptFile = async (file: File) => {
    if (file.size <= 0) {
      setError(IDENTITY_COPY.corrupt);
      onFile?.(null);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(IDENTITY_COPY.oversized);
      onFile?.(null);
      return;
    }
    const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!sniffImageKind(header)) {
      setError(IDENTITY_COPY.unsupported);
      onFile?.(null);
      return;
    }
    stopCamera();
    setCameraOpen(false);
    rememberFile(file);
  };

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (assigningRef.current) return;
    const file = event.target.files?.[0];
    if (file) void acceptFile(file);
  };

  const openCamera = async () => {
    setError("");
    setCameraReady(false);
    if (!isGetUserMediaSupported()) {
      setError("This browser does not support taking a photo.");
      return;
    }
    stopCamera();
    try {
      const stream = await openIdentityPreviewStream();
      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err) {
      setCameraOpen(false);
      setError(identityCameraMessage(err));
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    const stream = streamRef.current;
    const previewProblem = livePreviewProblem(video, stream);
    if (previewProblem || !video || !stream) {
      setCameraReady(false);
      setError(previewProblem ?? IDENTITY_COPY.cameraStarting);
      return;
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (width < 2 || height < 2) {
      setCameraReady(false);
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
    if (!blob || blob.size <= 0) {
      setError(IDENTITY_COPY.cameraFrame);
      return;
    }
    stopCamera();
    setCameraOpen(false);
    rememberFile(new File([blob], "profile-photo.jpg", { type: "image/jpeg" }));
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs font-semibold text-muted-foreground">
          Profile photo
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Upload a photo or take one. Use a clear picture of only your face.
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        name={inputName}
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        required={Boolean(inputName)}
        onChange={onInputChange}
      />

      {previewUrl && !cameraOpen && (
        <img
          src={previewUrl}
          alt="Profile photo preview"
          className="h-36 w-36 rounded-xl object-cover border border-border bg-card"
        />
      )}

      {cameraOpen && (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-border bg-card aspect-video">
            <video
              ref={videoRef}
              className="h-full w-full object-cover"
              muted
              playsInline
              autoPlay
            />
          </div>
          <p className={`text-sm font-semibold ${cameraReady ? "text-success" : "text-muted-foreground"}`}>
            {cameraReady ? "Camera ready" : IDENTITY_COPY.cameraStarting}
          </p>
        </div>
      )}

      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="h-4 w-4" />
          Upload Photo
        </Button>
        {cameraOpen ? (
          <Button
            type="button"
            className="flex-1"
            disabled={!cameraReady}
            onClick={() => void capture()}
          >
            <Camera className="h-4 w-4" />
            Use this photo
          </Button>
        ) : (
          <Button type="button" variant="outline" className="flex-1" onClick={() => void openCamera()}>
            <Camera className="h-4 w-4" />
            Take Photo
          </Button>
        )}
      </div>

      {error && (
        <p className="text-xs font-semibold text-danger bg-danger-soft px-3 py-2 rounded-lg">
          {error}
        </p>
      )}
    </div>
  );
}
