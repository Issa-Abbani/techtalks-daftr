"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CameraOff } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Modal } from "@/components/app/modal";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * Scans a barcode with the phone's camera.
 *
 * Chrome on Android (and some other browsers) has a built-in barcode reader, BarcodeDetector.
 * Where it's missing (iPhones, desktop Windows) the ZXing library reads the camera frames
 * instead. It's only downloaded the first time someone scans on such a device, so it never
 * slows down the page.
 */

type ScannerStrings = Dictionary["products"]["scanner"];

const noChanges = () => () => {};

/**
 * True when this browser can use a camera. False on the server and before hydration, and on
 * pages served over plain http (browsers only give the camera to https pages and localhost),
 * so the Scan button only appears where it can work.
 */
export function useCanScan() {
  return useSyncExternalStore(
    noChanges,
    () => typeof navigator.mediaDevices?.getUserMedia === "function",
    () => false
  );
}

type BarcodeScannerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the scanned code. The scanner closes itself afterwards. */
  onDetected: (code: string) => void;
  strings: ScannerStrings;
  closeLabel: string;
};

/** A modal showing the camera, which closes as soon as it reads a barcode. */
export function BarcodeScanner({ open, onOpenChange, onDetected, strings, closeLabel }: BarcodeScannerProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={strings.title} description={strings.line} closeLabel={closeLabel}>
      {/* Only mounted while the modal is open, so the camera turns off as soon as it closes. */}
      <CameraView
        strings={strings}
        onDetected={(code) => {
          onOpenChange(false);
          onDetected(code);
        }}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => onOpenChange(false)}
        className={cn(mainButtonClass, "h-11 px-4 sm:h-13 sm:px-6")}
      >
        {strings.cancel}
      </Button>
    </Modal>
  );
}

type CameraState = "starting" | "scanning" | "denied" | "noCamera" | "failed";

function CameraView({ strings, onDetected }: { strings: ScannerStrings; onDetected: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("starting");
  // The latest callback, so the camera isn't restarted every time the parent renders.
  const latestOnDetected = useRef(onDetected);
  useEffect(() => {
    latestOnDetected.current = onDetected;
  });

  useEffect(() => {
    let finished = false; // closed, or a code was read
    let stream: MediaStream | undefined;
    let stopReading = () => {};

    function found(code: string) {
      if (finished) return;
      finished = true;
      navigator.vibrate?.(80); // a small buzz, like a shop scanner's beep
      latestOnDetected.current(code);
    }

    async function start(element: HTMLVideoElement) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } }, // the back camera on phones
          audio: false,
        });
        if (finished) return stopCamera();
        element.srcObject = stream;
        await element.play();
        if (finished) return;
        setState("scanning");
        stopReading = await readBarcodes(element, found);
        if (finished) stopReading();
      } catch (error) {
        if (!finished) setState(cameraProblem(error));
      }
    }

    function stopCamera() {
      stream?.getTracks().forEach((track) => track.stop());
    }

    if (video.current) void start(video.current);
    return () => {
      finished = true;
      stopReading();
      stopCamera();
    };
  }, []);

  const problem = state === "denied" || state === "noCamera" || state === "failed";

  return (
    <div className="flex flex-col gap-3">
      <div className={cn("relative overflow-hidden rounded-[8px] bg-ink", problem && "hidden")}>
        {/* muted and playsInline let iPhones play the camera inside the page. */}
        <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" />
        {/* Where to hold the barcode. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-[12%] top-1/2 h-2/5 -translate-y-1/2 rounded-[8px] border-2 border-surface/80" />
      </div>
      <p role="status" className={cn("flex items-start gap-2 text-sm", problem ? "font-medium text-danger-solid" : "text-muted-foreground")}>
        {problem ? <CameraOff className="mt-px size-[18px] shrink-0" aria-hidden /> : null}
        {state === "scanning" ? "" : state === "starting" ? strings.starting : strings[state]}
      </p>
    </div>
  );
}

/** Which message to show when the camera can't start. */
function cameraProblem(error: unknown): CameraState {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "noCamera";
  return "failed";
}

// The barcodes printed on products (EAN/UPC), plus codes shops print on their own labels.
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

// BarcodeDetector isn't in TypeScript's built-in types yet.
type BarcodeDetectorClass = {
  new (options: { formats: string[] }): { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
  getSupportedFormats(): Promise<string[]>;
};

/** Reads barcodes from the playing video until stopped. Resolves to the function that stops it. */
async function readBarcodes(video: HTMLVideoElement, found: (code: string) => void): Promise<() => void> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  const supported = Detector ? (await Detector.getSupportedFormats()).filter((format) => FORMATS.includes(format)) : [];

  if (Detector && supported.length > 0) {
    const detector = new Detector({ formats: supported });
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const [barcode] = await detector.detect(video).catch(() => []);
      if (stopped) return;
      if (barcode?.rawValue) return found(barcode.rawValue);
      timer = setTimeout(look, 150); // about 6 looks a second is plenty, and easy on the battery
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  const { BrowserMultiFormatReader } = await import("@zxing/browser");
  const controls = new BrowserMultiFormatReader().scan(video, (result) => {
    if (result) found(result.getText());
  });
  return () => controls.stop();
}
