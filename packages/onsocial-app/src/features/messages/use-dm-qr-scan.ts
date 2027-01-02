'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type DoorCamera = typeof import('@/features/scarces/ticket-door-camera');

let doorCameraLoader: Promise<DoorCamera> | null = null;

function loadDoorCamera(): Promise<DoorCamera> {
  if (doorCameraLoader) return doorCameraLoader;
  doorCameraLoader = import('@/features/scarces/ticket-door-camera').catch(
    (error: unknown) => {
      doorCameraLoader = null;
      throw error;
    }
  );
  return doorCameraLoader;
}

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

function getBarcodeDetector():
  | (new (opts?: { formats?: string[] }) => BarcodeDetectorLike)
  | null {
  if (typeof window === 'undefined') return null;
  const ctor = (
    window as Window & {
      BarcodeDetector?: new (opts?: {
        formats?: string[];
      }) => BarcodeDetectorLike;
    }
  ).BarcodeDetector;
  return ctor ?? null;
}

/**
 * Rear camera + QR read for Transfer history. Reuses the ticket-door
 * camera open and jsQR frame reader. Paste stays the fallback.
 */
export function useDmQrScan({
  active,
  onCode,
}: {
  active: boolean;
  onCode: (code: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const cameraGenRef = useRef(0);
  const scanBusyRef = useRef(false);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    cameraGenRef.current += 1;
    if (scanTimerRef.current != null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    const video = videoRef.current;
    if (video) video.srcObject = null;
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    const generation = cameraGenRef.current + 1;
    cameraGenRef.current = generation;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      if (cameraGenRef.current !== generation) return;
      setCameraError('Camera unavailable on this device.');
      return;
    }
    try {
      const { openDoorCamera, qrTextFromVideoFrame } = await loadDoorCamera();
      if (cameraGenRef.current !== generation) return;
      const stream = await openDoorCamera();
      if (cameraGenRef.current !== generation) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (cameraGenRef.current !== generation) {
        stopCamera();
        return;
      }
      setCameraActive(true);
      const Detector = getBarcodeDetector();
      const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = canvas;
      const accept = (raw: string | null | undefined) => {
        const code = raw?.trim();
        if (
          !code ||
          scanBusyRef.current ||
          cameraGenRef.current !== generation
        ) {
          return;
        }
        scanBusyRef.current = true;
        onCodeRef.current(code);
        scanBusyRef.current = false;
      };
      scanTimerRef.current = window.setInterval(() => {
        const frame = videoRef.current;
        if (!frame || frame.readyState < 2 || scanBusyRef.current) return;
        if (detector) {
          void detector
            .detect(frame)
            .then((codes) => accept(codes[0]?.rawValue))
            .catch(() => {
              /* keep scanning */
            });
          return;
        }
        try {
          accept(qrTextFromVideoFrame(frame, canvas));
        } catch {
          /* keep scanning */
        }
      }, 400);
    } catch {
      if (cameraGenRef.current !== generation) return;
      stopCamera();
      setCameraError('Camera blocked in this browser.');
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!active) {
      stopCamera();
      return;
    }
    void startCamera();
    return () => stopCamera();
  }, [active, startCamera, stopCamera]);

  return { videoRef, cameraActive, cameraError };
}
