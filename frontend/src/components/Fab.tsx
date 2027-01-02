import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';

import { useFabAway } from '../hooks/useFabAway';
import { MdFabElement } from './md';

/** The round «+» (or extended pill with `text`) that adds a thing to a list: at the bottom right under the thumb on every screen that has one (the feed, the
    documents, the medicines, the pets). In a portal, so that no page-level containing block moves it, and
    stepping aside on a scroll down. `popup`: it opens a sheet and not a screen. */
export function Fab({ label, text, onClick, onIntent, popup = false }: { label: string; text?: string; onClick: () => void; onIntent?: () => void; popup?: boolean }) {
  const away = useFabAway();
  return createPortal(
    <MdFabElement
      variant="primary"
      className={`app-fab${away ? ' app-fab--away' : ''}`}
      label={text}
      aria-label={label}
      aria-haspopup={popup ? 'dialog' : undefined}
      onClick={onClick}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
    >
      <span slot="icon" aria-hidden style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <Plus size={24} strokeWidth={2.2} />
      </span>
    </MdFabElement>,
    document.body,
  );
}
