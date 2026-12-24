import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Grid3x3, Images, SlidersHorizontal, Zap } from 'lucide-react';
import { haptic } from '../utils/platform.js';

export function ScannerModal({ onClose, onFinishCaptures, onToast }) {
  const [captured, setCaptured] = useState([]); // Array<{ id, file, url }>
  const [showGrid, setShowGrid] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const [camError, setCamError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const nativeCamRef = useRef(null);

  const startLiveCamera = async () => {
    setCamError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Live preview unavailable — tap Open Camera to snap photos directly.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      const track = stream.getVideoTracks()[0];
      if (track?.getCapabilities) {
        const caps = track.getCapabilities();
        if (caps.torch) setTorchSupported(true);
      }
      setLiveReady(true);
    } catch {
      setCamError('Camera permission denied or unavailable. Tap Retry Live Camera, Open Camera, or Import Photos.');
    }
  };

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setCamError('Live preview unavailable — tap Open Camera to snap photos directly.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        if (track?.getCapabilities) {
          const caps = track.getCapabilities();
          if (caps.torch) setTorchSupported(true);
        }
        setLiveReady(true);
      } catch {
        if (!cancelled) {
          setCamError('Allow camera access to scan live — or tap Open Camera / Import Photos.');
        }
      }
    };
    init();
    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) {
      onToast?.('Flashlight is not available on this device/browser.');
      return;
    }
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      onToast?.('Could not toggle flashlight.');
    }
  };

  const addFiles = (list) => {
    const arr = Array.from(list || []);
    if (!arr.length) return;
    const next = arr.map((f) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      file: f,
      url: URL.createObjectURL(f),
    }));
    setCaptured((prev) => [...prev, ...next]);
    haptic(15);
  };

  const captureFrame = () => {
    if (!liveReady || !videoRef.current) {
      nativeCamRef.current?.click();
      return;
    }
    const v = videoRef.current;
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth || 1280;
    cv.height = v.videoHeight || 720;
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    cv.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `scan_${Date.now()}.jpg`, { type: 'image/jpeg' });
        addFiles([file]);
      },
      'image/jpeg',
      0.92
    );
  };

  const proceedToStudio = () => {
    if (!captured.length) {
      onToast?.('Capture or import at least 1 page first.');
      return;
    }
    onFinishCaptures(captured.map((c) => c.file));
  };

  const last = captured[captured.length - 1];

  return (
    <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Document Scanner">
      {/* Clean dark top bar: Back, Flash, Grid */}
      <div className="scanner-topbar">
        <button className="scanner-icon-btn" onClick={onClose} aria-label="Close scanner">
          <ArrowLeft size={22} />
        </button>
        <button
          className={`scanner-icon-btn${torchOn ? ' active' : ''}`}
          onClick={toggleTorch}
          aria-label="Toggle flash"
        >
          <Zap size={20} />
        </button>
        <button
          className={`scanner-icon-btn${showGrid ? ' active' : ''}`}
          onClick={() => setShowGrid((g) => !g)}
          aria-label="Toggle grid"
        >
          <Grid3x3 size={20} />
        </button>
      </div>

      {/* Camera Viewfinder */}
      <div className="scanner-stage">
        {liveReady ? (
          <video ref={videoRef} playsInline muted className="scanner-video" />
        ) : (
          <div className="scanner-fallback">
            <Camera size={52} style={{ color: '#60a5fa', marginBottom: 12 }} />
            <strong>Scan Documents</strong>
            <p>{camError || 'Starting camera…'}</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn-primary" onClick={() => nativeCamRef.current?.click()}>
                <Camera size={16} /> Open Camera
              </button>
              <button className="btn-secondary" style={{ background: '#1e293b', color: '#fff', borderColor: '#334155' }} onClick={startLiveCamera}>
                Try Live Camera
              </button>
              <button className="btn-secondary" style={{ background: '#1e293b', color: '#fff', borderColor: '#334155' }} onClick={() => fileInputRef.current?.click()}>
                <Images size={16} /> Import Photos
              </button>
            </div>
          </div>
        )}

        {showGrid && liveReady && <div className="scanner-grid-lines" />}
        {liveReady && <div className="scanner-frame-guide" />}
      </div>

      {/* Bottom Shutter Bar with Captured Thumbnail Stack & Badge Count */}
      <div className="scanner-bottom-bar">
        <button className="scanner-side-btn" onClick={() => fileInputRef.current?.click()} aria-label="Import from gallery">
          <Images size={24} />
          <span>Import</span>
        </button>

        <button className="scanner-shutter" onClick={captureFrame} aria-label="Capture page">
          <span className="scanner-shutter-inner" />
        </button>

        <button
          className="scanner-stack-btn"
          onClick={proceedToStudio}
          aria-label={captured.length ? `Edit ${captured.length} scanned pages` : 'Edit scanned pages'}
          style={{ opacity: captured.length ? 1 : 0.45 }}
        >
          {last ? (
            <img src={last.url} alt="Latest scan" />
          ) : (
            <SlidersHorizontal size={22} />
          )}
          {captured.length > 0 && <span className="scanner-count-badge">{captured.length}</span>}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        className="upload-input"
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
      />
      <input
        ref={nativeCamRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="upload-input"
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
      />
    </div>
  );
}
