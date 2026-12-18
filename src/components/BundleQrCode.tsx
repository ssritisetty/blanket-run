import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { buildBundleQrValue } from '../lib/qr';

export function BundleQrCode({ bundleId, label }: { bundleId: string; label?: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(buildBundleQrValue(bundleId), { width: 180, margin: 1 })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [bundleId, open]);

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button type="button" className="ghost sm" onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide QR' : 'Show QR'}
      </button>
      {open && dataUrl && (
        <div className="qr-popover">
          <img src={dataUrl} alt={`QR for bundle ${bundleId}`} width={110} height={110} />
          <div style={{ fontSize: '0.72rem', wordBreak: 'break-all' }}>
            {label ?? bundleId.slice(0, 12)}
          </div>
          <a href={dataUrl} download={`bundle-${bundleId.slice(0, 8)}.png`} className="qr-dl">
            Download PNG
          </a>
        </div>
      )}
    </div>
  );
}
