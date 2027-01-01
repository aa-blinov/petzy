import { createContext, useContext } from 'react';

export type MdFormLayout = 'vertical' | 'horizontal';

export const MdFormContext = createContext<{ layout: MdFormLayout }>({ layout: 'vertical' });
export const MdFormItemContext = createContext<{ inputId: string } | null>(null);

export function useMdFormLayout(): MdFormLayout {
  return useContext(MdFormContext).layout;
}

export function useMdFormItem(): { inputId: string } | null {
  return useContext(MdFormItemContext);
}
