import React from 'react';
import { createComponent } from '@lit/react';
import { MdList as MdListWeb } from '@material/web/list/list.js';
import { MdListItem as MdListItemWeb } from '@material/web/list/list-item.js';

/** Thin React wrapper around official @material/web md-list. */
export const MdList = createComponent({
  tagName: 'md-list',
  elementClass: MdListWeb,
  react: React,
});

/** Thin React wrapper around official @material/web md-list-item. */
export const MdListItem = createComponent({
  tagName: 'md-list-item',
  elementClass: MdListItemWeb,
  react: React,
});
