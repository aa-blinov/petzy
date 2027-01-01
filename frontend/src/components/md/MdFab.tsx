import React from 'react';
import { createComponent } from '@lit/react';
import { MdFab as MdFabWeb } from '@material/web/fab/fab.js';

/** Thin React wrapper around official @material/web md-fab. */
export const MdFabElement = createComponent({
  tagName: 'md-fab',
  elementClass: MdFabWeb,
  react: React,
});
