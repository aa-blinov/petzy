import { useMemo } from 'react';
import { encodeQrMatrix, qrMatrixToPath } from '../utils/qrSvg';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label: string;
  className?: string;
}

/** Offline SVG QR code rendered inside a crisp white quiet zone so it scans cleanly in light and dark themes. */
export function QrCodeSvg({ value, size = 176, label, className }: QrCodeSvgProps) {
  const qr = useMemo(() => {
    try {
      const matrix = encodeQrMatrix(value);
      return { size: matrix.size, path: qrMatrixToPath(matrix) };
    } catch {
      return null;
    }
  }, [value]);

  if (!qr) return null;
  const quiet = 2;
  const box = qr.size + quiet * 2;

  return (
    <div className={className}>
      <svg
        role="img"
        aria-label={label}
        width={size}
        height={size}
        viewBox={`${-quiet} ${-quiet} ${box} ${box}`}
        shapeRendering="crispEdges"
        style={{ display: 'block' }}
      >
        <rect x={-quiet} y={-quiet} width={box} height={box} fill="#ffffff" />
        <path d={qr.path} fill="#111111" />
      </svg>
    </div>
  );
}
