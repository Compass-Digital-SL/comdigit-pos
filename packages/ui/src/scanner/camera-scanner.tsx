import { t } from "@comdigit/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/button.js";
import { cn } from "../lib/cn.js";
import {
  type BarcodeDetectorLike,
  type BarcodeResult,
  isBarcodeDetectorSupported,
  isCameraSupported,
} from "./types.js";

export type ScannerStatus =
  | "idle"
  | "starting"
  | "scanning"
  | "stopped"
  | "denied"
  | "no-camera"
  | "unsupported";

export interface CameraScannerProps {
  /** Called for each decoded barcode. In continuous mode, repeatedly. */
  onResult: (result: BarcodeResult) => void;
  /** Barcode symbologies to look for. Defaults to the common retail set. */
  formats?: string[];
  /** Keep scanning after the first hit (default true). */
  continuous?: boolean;
  /** Start automatically on mount (default false — user taps to start). */
  autoStart?: boolean;
  /** Decode interval in ms (default 150; the ≤300 ms budget allows two tries). */
  intervalMs?: number;
  onError?: (error: unknown) => void;
  className?: string;
}

const DEFAULT_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];

/**
 * Continuous camera barcode scanner. Uses the native `BarcodeDetector` where
 * available (Android Chrome) and falls back to ZXing-WASM (iOS Safari). Supports
 * a torch toggle where the device exposes it. Decode is throttled to
 * `intervalMs` to stay within the ≤ 300 ms budget on the reference phone (T11).
 *
 * The camera path depends on `getUserMedia`/`BarcodeDetector` and is verified
 * manually on-device (see the PR notes); the pure strategy logic in
 * `./types.ts` is unit-tested.
 */
export function CameraScanner({
  onResult,
  formats = DEFAULT_FORMATS,
  continuous = true,
  autoStart = false,
  intervalMs = 150,
  onError,
  className,
}: CameraScannerProps): React.ReactNode {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const wasmReadRef = useRef<((image: ImageData) => Promise<BarcodeResult[]>) | null>(null);
  const loopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef(false);

  const [status, setStatus] = useState<ScannerStatus>("idle");
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  const stop = useCallback(() => {
    runningRef.current = false;
    if (loopRef.current) {
      clearTimeout(loopRef.current);
      loopRef.current = null;
    }
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    detectorRef.current = null;
    setTorchOn(false);
    setTorchSupported(false);
    setStatus("stopped");
  }, []);

  const decodeFrame = useCallback(async (): Promise<BarcodeResult[]> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return [];
    if (detectorRef.current) {
      const found = await detectorRef.current.detect(video);
      return found.map((f) => ({ rawValue: f.rawValue, format: f.format }));
    }
    const read = wasmReadRef.current;
    if (!read) return [];
    if (!canvasRef.current) canvasRef.current = document.createElement("canvas");
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return [];
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return read(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current) return;
    if (!isCameraSupported()) {
      setStatus("unsupported");
      return;
    }
    setStatus("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      // Torch capability (not standard-typed; feature-detected).
      const [track] = stream.getVideoTracks();
      const caps = (track?.getCapabilities?.() ?? {}) as unknown as { torch?: boolean };
      setTorchSupported(Boolean(caps.torch));

      if (isBarcodeDetectorSupported() && window.BarcodeDetector) {
        detectorRef.current = new window.BarcodeDetector({ formats });
      } else {
        const mod = (await import("zxing-wasm/reader")) as unknown as {
          readBarcodes: (
            image: ImageData,
            opts?: { formats?: string[] },
          ) => Promise<{ text: string; format: string }[]>;
        };
        wasmReadRef.current = async (image) =>
          (await mod.readBarcodes(image)).map((r) => ({ rawValue: r.text, format: r.format }));
      }

      runningRef.current = true;
      setStatus("scanning");

      const tick = async () => {
        if (!runningRef.current) return;
        try {
          const results = await decodeFrame();
          if (results.length > 0 && results[0]) {
            onResult(results[0]);
            if (!continuous) {
              stop();
              return;
            }
          }
        } catch (err) {
          onError?.(err);
        }
        if (runningRef.current) loopRef.current = setTimeout(tick, intervalMs);
      };
      loopRef.current = setTimeout(tick, intervalMs);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      setStatus(name === "NotAllowedError" ? "denied" : "no-camera");
      onError?.(err);
      stop();
    }
  }, [continuous, decodeFrame, formats, intervalMs, onError, onResult, stop]);

  const toggleTorch = useCallback(async () => {
    const [track] = streamRef.current?.getVideoTracks() ?? [];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch (err) {
      onError?.(err);
    }
  }, [torchOn, onError]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: start/stop are stable; run once on mount
  useEffect(() => {
    if (autoStart) void start();
    return () => stop();
  }, []);

  const scanning = status === "scanning" || status === "starting";
  const message =
    status === "denied"
      ? t("ui.scanner.permissionDenied")
      : status === "no-camera"
        ? t("ui.scanner.noCamera")
        : status === "unsupported"
          ? t("ui.scanner.unsupported")
          : status === "scanning"
            ? t("ui.scanner.scanning")
            : "";

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-foreground/90 sm:aspect-video">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
        {message && (
          <p className="absolute inset-x-0 bottom-0 bg-foreground/60 p-2 text-center text-sm text-background">
            {message}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        {scanning ? (
          <Button variant="secondary" size="touch" onClick={stop} className="flex-1">
            {t("ui.scanner.stop")}
          </Button>
        ) : (
          <Button size="touch" onClick={() => void start()} className="flex-1">
            {t("ui.scanner.start")}
          </Button>
        )}
        {torchSupported && (
          <Button
            variant="outline"
            size="touch"
            aria-pressed={torchOn}
            onClick={() => void toggleTorch()}
          >
            {t("ui.scanner.torch")}
          </Button>
        )}
      </div>
    </div>
  );
}
