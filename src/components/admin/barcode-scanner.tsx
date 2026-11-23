"use client";

import { useEffect, useRef, useState } from "react";
import { Flashlight, Loader2, X } from "lucide-react";

type NativeDetector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type NativeDetectorClass = (new (o: { formats: string[] }) => NativeDetector) & { getSupportedFormats?: () => Promise<string[]> };

const FORMATS = ["code_128", "ean_13", "ean_8", "upc_a", "qr_code"];
/** The same code counts again only after it has been out of view this long (move away, then scan the next one). */
const REPEAT_MS = 1200;

/**
 * Full-screen camera scanner. Uses the phone's built-in barcode reader when there is one (Android Chrome),
 * otherwise ZXing in JavaScript (iPhone Safari, desktop). Keeps scanning until closed.
 */
export function BarcodeScanner({ onCode, onClose, status }: { onCode: (code: string) => void; onClose: () => void; status?: React.ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(true);
  const [torch, setTorch] = useState<null | { on: boolean; set: (on: boolean) => Promise<void> }>(null);

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stopped = false;
    let stopFn: () => void = () => {};
    // seenAt moves on every frame the code is visible, so a package held in view counts once.
    const last = { code: "", seenAt: 0 };
    const emit = (raw: string) => {
      const code = raw.trim();
      const now = Date.now();
      if (!code) return;
      const repeat = code === last.code && now - last.seenAt < REPEAT_MS;
      last.code = code;
      last.seenAt = now;
      if (!repeat) onCodeRef.current(code);
    };

    (async () => {
      const video = videoRef.current!;
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't use the camera here. Open the site over https (the live site), or type the code below.");
        return;
      }
      const Native = (globalThis as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
      const nativeFormats = Native?.getSupportedFormats ? await Native.getSupportedFormats().catch(() => []) : [];
      try {
        if (Native && nativeFormats.includes("code_128")) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
          if (stopped) return stream.getTracks().forEach((t) => t.stop());
          video.srcObject = stream;
          await video.play();
          const detector = new Native({ formats: FORMATS.filter((f) => nativeFormats.includes(f)) });
          let timer = 0;
          const tick = async () => {
            if (stopped) return;
            try {
              if (video.readyState >= 2) (await detector.detect(video)).forEach((b) => emit(b.rawValue));
            } catch {
              /* a frame that can't be read */
            }
            timer = window.setTimeout(tick, 120);
          };
          tick();
          stopFn = () => {
            clearTimeout(timer);
            stream.getTracks().forEach((t) => t.stop());
          };
          setupTorch(stream);
        } else {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.QR_CODE]);
          hints.set(DecodeHintType.TRY_HARDER, true);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
          const controls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false },
            video,
            (result) => result && emit(result.getText()),
          );
          if (stopped) return controls.stop();
          stopFn = () => controls.stop();
          if (controls.switchTorch) setTorch({ on: false, set: controls.switchTorch });
        }
        setStarting(false);
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        setError(
          name === "NotAllowedError"
            ? "Camera permission was blocked. Allow the camera for this site in the browser settings, then try again."
            : name === "NotFoundError"
              ? "No camera found on this device. Type the code below, or use a USB scanner."
              : "Couldn't start the camera. Close other apps using it and try again.",
        );
      }
    })();

    function setupTorch(stream: MediaStream) {
      const track = stream.getVideoTracks()[0];
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (caps.torch) setTorch({ on: false, set: (on) => track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }) });
    }

    return () => {
      stopped = true;
      stopFn();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Scan barcode">
      <div className="flex items-center justify-between gap-3 p-3">
        <p className="text-sm font-medium">Point the camera at the barcode</p>
        <div className="flex gap-2">
          {torch && (
            <button
              type="button"
              onClick={() => torch.set(!torch.on).then(() => setTorch({ ...torch, on: !torch.on })).catch(() => setTorch(null))}
              className={`grid size-10 place-items-center rounded-full ${torch.on ? "bg-white text-black" : "bg-white/15"}`}
              aria-label={torch.on ? "Turn light off" : "Turn light on"}
            >
              <Flashlight className="size-5" />
            </button>
          )}
          <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/15" aria-label="Close scanner">
            <X className="size-5" />
          </button>
        </div>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} className="absolute inset-0 size-full object-cover" playsInline muted />
        <div aria-hidden className="absolute inset-x-8 top-1/2 h-32 -translate-y-1/2 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
          <div className="absolute inset-x-4 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-red-500" />
        </div>
        {starting && !error && (
          <div className="absolute inset-0 grid place-items-center">
            <Loader2 className="size-8 animate-spin" />
          </div>
        )}
        {error && <p className="absolute inset-x-4 top-6 rounded-xl bg-red-600 p-4 text-sm">{error}</p>}
      </div>
      <div className="min-h-20 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{status}</div>
    </div>
  );
}
