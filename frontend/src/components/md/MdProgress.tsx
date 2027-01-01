import React from 'react';
import { createComponent } from '@lit/react';
import { MdCircularProgress as MdCircularProgressWeb } from '@material/web/progress/circular-progress.js';
import { MdLinearProgress as MdLinearProgressWeb } from '@material/web/progress/linear-progress.js';

/** Thin React wrapper around official @material/web md-circular-progress. */
export const MdCircularProgress = createComponent({
  tagName: 'md-circular-progress',
  elementClass: MdCircularProgressWeb,
  react: React,
});

/** Thin React wrapper around official @material/web md-linear-progress. */
export const MdLinearProgress = createComponent({
  tagName: 'md-linear-progress',
  elementClass: MdLinearProgressWeb,
  react: React,
});
