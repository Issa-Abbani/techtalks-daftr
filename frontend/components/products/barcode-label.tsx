import { ean13Stripes } from "@/lib/barcode";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
 * A printed barcode label: the product's name, its EAN-13 barcode with the digits underneath
 * (so the code can be typed if a scanner fails), and its price.
 * Always black on white paper (`paper` tokens), in dark mode too.
 */

// The barcode is drawn on a grid of stripes. EAN-13 is 95 stripes wide, with blank space
// (the "quiet zone") on each side that scanners need: 11 stripes on the left, where the
// first digit is printed, and 7 on the right.
const QUIET_LEFT = 11;
const QUIET_RIGHT = 7;
const WIDTH = QUIET_LEFT + 95 + QUIET_RIGHT;
const BAR_HEIGHT = 50;
const GUARD_HEIGHT = 55; // the start, middle and end markers reach down between the digits
const HEIGHT = 63;
const GUARDS = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);

/** An EAN-13 barcode as a sharp, scalable drawing. `ean` must be a valid 13-digit code. */
export function BarcodeSvg({ ean, className }: { ean: string; className?: string }) {
  const stripes = ean13Stripes(ean);
  const bars: { x: number; width: number; height: number }[] = [];
  [...stripes].forEach((stripe, i) => {
    if (stripe !== "1") return;
    const height = GUARDS.has(i) ? GUARD_HEIGHT : BAR_HEIGHT;
    const last = bars.at(-1);
    // Neighbouring black stripes of the same height are one bar.
    if (last && last.x + last.width === QUIET_LEFT + i && last.height === height) last.width += 1;
    else bars.push({ x: QUIET_LEFT + i, width: 1, height });
  });

  // Where each digit goes: the first in the left quiet zone, then two groups of six,
  // each digit under its own 7 stripes.
  const digitX = (i: number) =>
    i === 0 ? QUIET_LEFT / 2 : QUIET_LEFT + 3 + (i - 1) * 7 + 3.5 + (i > 6 ? 5 : 0);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={ean}
      // Barcodes read left to right on the Arabic page too.
      direction="ltr"
      // Hard edges: blurred stripe edges make cheap label printers and scanners struggle.
      shapeRendering="crispEdges"
      className={cn("block w-full fill-current", className)}
    >
      {bars.map((bar) => (
        <rect key={bar.x} x={bar.x} y={0} width={bar.width} height={bar.height} />
      ))}
      {[...ean].map((digit, i) => (
        <text key={i} x={digitX(i)} y={HEIGHT - 1} fontSize={8} textAnchor="middle" fontFamily="ui-monospace, monospace">
          {digit}
        </text>
      ))}
    </svg>
  );
}

export type LabelSize = "label" | "sheet";

/** One label. Its size comes from the parent: 40x30 mm on a label printer, 70x37 mm on an A4 sheet. */
export function BarcodeLabel({ name, price, ean, size }: { name: string; price: number; ean: string; size: LabelSize }) {
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-between overflow-hidden bg-paper text-center text-paper-ink",
        size === "label" ? "gap-[0.5mm] p-[1.5mm]" : "gap-[1mm] px-[4mm] py-[2.5mm]"
      )}
    >
      <p className={cn("line-clamp-2 w-full leading-tight font-semibold break-words", size === "label" ? "text-[7pt]" : "text-[9pt]")}>
        {name}
      </p>
      <BarcodeSvg ean={ean} className="min-h-0 flex-1" />
      <p dir="ltr" className={cn("leading-none font-bold tabular-nums", size === "label" ? "text-[9pt]" : "text-[11pt]")}>
        {formatPrice(price)}
      </p>
    </div>
  );
}
