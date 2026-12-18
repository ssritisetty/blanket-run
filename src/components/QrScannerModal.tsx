import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { buildBundleQrValue, parseBundleQrValue } from '../lib/qr';

interface QrScannerModalProps {
  expectedBundleId: string;
  title: string;
  placeholder: string;
  confirmLabel: string;
  closeLabel: string;
  onVerified: () => void;
  onClose: () => void;
}

export function QrScannerModal({
  expectedBundleId,
  title,
  placeholder,
  confirmLabel,
  closeLabel,
  onVerified,
  onClose,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [manualValue, setManualValue] = useState('');
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);

  function verifyCode(raw: string) {
    const parsedId = parseBundleQrValue(raw);
    if (parsedId === expectedBundleId) {
      onVerified();
      return true;
    }
    setError(`QR mismatch. Expected code for bundle ${expectedBundleId.slice(0, 8)}…`);
    return false;
  }

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraActive(true);

        const tick = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height);
              if (code?.data && verifyCode(code.data)) {
                return;
              }
            }
          }
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      } catch {
        setCameraActive(false);
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expectedBundleId]);

  async function handleQrImageUpload(file: File | undefined) {
    if (!file) return;
    setError('');
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imgData.data, imgData.width, imgData.height);
    if (!code?.data) {
      setError('Could not detect a QR code in that image.');
      return;
    }
    verifyCode(code.data);
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-card">
        <div className="card-head">
          <h2>{title}</h2>
          <button type="button" className="ghost sm" onClick={onClose}>
            {closeLabel}
          </button>
        </div>

        <p className="muted" style={{ marginTop: 0 }}>
          Point your camera at the bundle label, upload a QR PNG, or verify code{' '}
          <code>{buildBundleQrValue(expectedBundleId)}</code>.
        </p>

        {error && <div className="banner error">{error}</div>}

        <div className="qr-video-wrap" style={{ display: cameraActive ? 'block' : 'none' }}>
          <video ref={videoRef} playsInline muted style={{ width: '100%', borderRadius: 8 }} />
        </div>
        <canvas ref={canvasRef} style={{ display: 'none' }} />

        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          <label className="muted" style={{ fontWeight: 600 }}>
            Upload QR photo / PNG:
            <input
              type="file"
              accept="image/*"
              onChange={(e) => void handleQrImageUpload(e.target.files?.[0])}
              style={{ marginTop: 4 }}
            />
          </label>

          <input
            value={manualValue}
            onChange={(e) => setManualValue(e.target.value)}
            placeholder={placeholder}
          />
          <div className="inline-actions">
            <button
              type="button"
              onClick={() => verifyCode(manualValue)}
              disabled={!manualValue.trim()}
            >
              {confirmLabel}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => setManualValue(buildBundleQrValue(expectedBundleId))}
            >
              Auto-fill label code (demo)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
