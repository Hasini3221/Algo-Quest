import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';

interface QrCodePanelProps {
  roomCode: string;
  compact?: boolean;
}

export function QrCodePanel({ roomCode, compact = false }: QrCodePanelProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join/${encodeURIComponent(roomCode.toUpperCase())}`
      : `/join/${roomCode.toUpperCase()}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(joinUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `ALGO-QUEST-${roomCode.toUpperCase()}-QR.png`;
    a.click();
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR code to join room ${roomCode}`}
            className={compact ? 'w-36 h-36 object-contain' : 'w-48 h-48 object-contain'}
          />
        ) : (
          <div
            className={`${
              compact ? 'w-36 h-36' : 'w-48 h-48'
            } flex items-center justify-center bg-slate-50 text-xs text-slate-500 rounded-lg`}
          >
            Generating QR…
          </div>
        )}
      </div>

      <div className="text-center space-y-1">
        <div className="text-xs font-medium text-slate-500">Room Code</div>
        <div className="font-mono text-2xl font-semibold tracking-widest text-teal-800 tabular-nums">
          {roomCode.toUpperCase()}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-teal-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Link Copied' : 'Copy Join Link'}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={!dataUrl}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Download QR
        </button>
        <a
          href={joinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-teal-700 transition-colors whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Open Join Page
        </a>
      </div>
    </div>
  );
}
