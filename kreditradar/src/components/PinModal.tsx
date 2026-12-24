import { Lock, X, Delete } from 'lucide-react';
import { useEffect, useState } from 'react';

interface PinModalProps {
  onClose: () => void;
  onSuccess: (token: string) => void;
}

export function PinModal({ onClose, onSuccess }: PinModalProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submitPin = async (value: string) => {
    if (value.length < 4 || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: value }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setError(data.error || 'PIN-kod noto‘g‘ri.');
        setPin('');
        return;
      }
      onSuccess(data.token);
    } catch {
      setError('Server bilan bog‘lanishda xatolik yuz berdi.');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (loading || pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    setError('');
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
    setError('');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (/^\d$/.test(e.key)) handleDigit(e.key);
      else if (e.key === 'Backspace') handleBackspace();
      else if (e.key === 'Enter' && pin.length >= 4) void submitPin(pin);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-title"
    >
      <div className="w-full max-w-xs rounded-2xl bg-white p-6 shadow-2xl animate-pop-in">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F172A] text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 id="pin-title" className="text-base font-bold text-[#0F172A]">
                Admin kirish
              </h2>
              <p className="text-xs text-slate-500">4 xonali PIN-kodni kiriting</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="my-6 flex items-center justify-center gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`h-3.5 w-3.5 rounded-full transition-all ${
                i < pin.length ? 'scale-110 bg-[#1E3A8A]' : 'bg-slate-200'
              }`}
            />
          ))}
        </div>

        {error ? (
          <p className="mb-4 text-center text-xs font-medium text-red-600">{error}</p>
        ) : (
          <p className="mb-4 text-center text-xs text-slate-400">
            {loading ? 'Tekshirilmoqda...' : 'Xavfsiz server tekshiruvi'}
          </p>
        )}

        <div className="grid grid-cols-3 gap-2.5">
          {keys.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              disabled={loading}
              className="flex h-13 items-center justify-center rounded-xl bg-[#EEF2F6] font-mono text-lg font-semibold text-[#0F172A] transition-colors hover:bg-slate-200 active:scale-95 disabled:opacity-50"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPin('')}
            disabled={loading}
            className="flex h-13 items-center justify-center rounded-xl text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100"
          >
            Tozalash
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            disabled={loading}
            className="flex h-13 items-center justify-center rounded-xl bg-[#EEF2F6] font-mono text-lg font-semibold text-[#0F172A] transition-colors hover:bg-slate-200 active:scale-95 disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            disabled={loading}
            aria-label="O‘chirish"
            className="flex h-13 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 active:scale-95"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
