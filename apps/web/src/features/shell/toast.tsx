import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  Toast,
  ToastAction,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
} from '@/ui/parts';

type Toaster = ReturnType<typeof createToaster<ReactNode>>;
const ToastContext = createContext<Toaster | null>(null);

/** One toaster for the whole console (065): any page says what just happened, with « Annuler ». */
export function ToastProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [toaster] = useState(() => createToaster());
  return (
    <ToastContext.Provider value={toaster}>
      {children}
      <ToastRegion toaster={toaster}>
        {() => (
          <Toast>
            <div>
              <ToastTitle />
              <ToastDescription />
            </div>
            <ToastAction />
          </Toast>
        )}
      </ToastRegion>
    </ToastContext.Provider>
  );
}

export function useToast(): Toaster {
  const toaster = useContext(ToastContext);
  if (!toaster) throw new Error('useToast outside ToastProvider');
  return toaster;
}
