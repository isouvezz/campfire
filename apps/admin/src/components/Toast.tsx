'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle, XCircle, Info, X } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const TOAST_STYLES: Record<ToastType, { bg: string; border: string; icon: typeof CheckCircle }> = {
  success: { bg: 'bg-green-500/10', border: 'border-green-500/30', icon: CheckCircle },
  error: { bg: 'bg-red-500/10', border: 'border-red-500/30', icon: XCircle },
  info: { bg: 'bg-blue-500/10', border: 'border-blue-500/30', icon: Info },
};

const TOAST_TEXT: Record<ToastType, string> = {
  success: 'text-green-400',
  error: 'text-red-400',
  info: 'text-blue-400',
};

let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: ToastType = 'info') => {
    const id = ++nextId;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[9999] flex flex-col-reverse gap-2">
        {toasts.map((t) => {
          const style = TOAST_STYLES[t.type];
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              className={`flex items-center gap-2.5 rounded-lg border ${style.border} ${style.bg} px-4 py-3 shadow-lg backdrop-blur-sm`}
              style={{ animation: 'slideIn 0.2s ease-out' }}
            >
              <Icon size={16} className={TOAST_TEXT[t.type]} />
              <span className={`text-sm ${TOAST_TEXT[t.type]}`}>{t.message}</span>
              <button
                onClick={() => dismiss(t.id)}
                className="ml-2 rounded p-0.5 text-zinc-500 hover:text-zinc-300"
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
