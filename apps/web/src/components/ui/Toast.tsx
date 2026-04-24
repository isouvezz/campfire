'use client';

import { createContext, useCallback, useContext, useState } from 'react';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `toast-${Date.now()}`;
    setToasts((prev) => [...prev, { id, message, type }]);

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast: addToast }}>
      {children}

      {/* 토스트 컨테이너 */}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 pb-[env(safe-area-inset-bottom)]" role="region" aria-label="알림">
        {toasts.map((t) => {
          const Icon = t.type === 'success' ? CheckCircle : t.type === 'error' ? AlertCircle : Info;
          const colors = {
            success: 'border-green-500/30 bg-green-950/90 text-green-200',
            error: 'border-red-500/30 bg-red-950/90 text-red-200',
            info: 'border-blue-500/30 bg-blue-950/90 text-blue-200',
          };

          return (
            <div
              key={t.id}
              role="alert"
              className={`flex items-center gap-2 rounded-lg border px-4 py-3 shadow-lg backdrop-blur-sm animate-in slide-in-from-right max-w-[90vw] ${colors[t.type]}`}
              style={{ animation: 'slideIn 200ms ease-out' }}
            >
              <Icon size={16} className="shrink-0" />
              <span className="text-sm">{t.message}</span>
              <button
                onClick={() => removeToast(t.id)}
                className="ml-2 shrink-0 rounded p-1 opacity-60 hover:opacity-100"
                aria-label="알림 닫기"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
