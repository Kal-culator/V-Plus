import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root';
import { updateSettings, upsertCachedTimetable } from '../../core/storage/client';
import type {
  CourseKind,
  ExtensionSettings,
  TimetableDay,
  TimetableSlot,
} from '../../core/storage/schema';
import type { ParsedTimetableData } from '../../parsers/timetable';
import { parseTimetable } from '../../parsers/timetable';
import {
  exportTimetableIcs,
  findFreeGaps,
  formatDuration,
} from '../timetable-tools';
import {
  createDocumentMountState,
  mountDocumentSingleton,
} from '../shared/mountSingleton';

const TIMETABLE_SHADOW_CSS = `
  :host {
    display: block !important;
    width: 100% !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    clear: both !important;
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  .vh-tt-root {
    position: relative;
    width: 100%;
    max-width: 100%;
    overflow: hidden;
    margin: 14px 0 20px;
    padding: 18px;
    border-radius: 14px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: var(--vh-surface, #111827);
    color: var(--vh-text, #f1f5f9);
    box-shadow: 0 12px 32px rgba(2, 6, 23, 0.38);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    font-size: 12px;
  }

  .vh-tt-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 14px;
  }

  .vh-tt-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .vh-tt-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .vh-tt-title {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #f8fafc;
  }

  .vh-tt-meta {
    margin: 0;
    color: var(--vh-text-muted, #94a3b8);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .vh-tt-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    border: 1px solid rgba(56, 189, 248, 0.32);
    background: rgba(56, 189, 248, 0.12);
    color: #7dd3fc;
  }

  .vh-tt-status-pill.is-live {
    border-color: rgba(34, 197, 94, 0.42);
    background: rgba(34, 197, 94, 0.14);
    color: #4ade80;
  }

  .vh-tt-status-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: currentColor;
    box-shadow: 0 0 8px currentColor;
  }

  .vh-tt-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .vh-tt-filters {
    display: inline-flex;
    align-items: center;
    padding: 3px;
    border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: rgba(9, 13, 22, 0.85);
    gap: 3px;
  }

  .vh-tt-filter-btn {
    border: 1px solid transparent;
    background: transparent;
    color: #94a3b8;
    border-radius: 8px;
    padding: 5px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
  }

  .vh-tt-filter-btn:hover {
    color: #f1f5f9;
    background: rgba(148, 163, 184, 0.08);
  }

  .vh-tt-filter-btn[aria-pressed="true"] {
    background: rgba(56, 189, 248, 0.16);
    border-color: rgba(56, 189, 248, 0.38);
    color: #f8fafc;
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.16);
  }

  .vh-tt-btn {
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(17, 24, 39, 0.78);
    color: var(--vh-text, #f1f5f9);
    border-radius: 9px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
  }

  .vh-tt-btn:hover {
    border-color: rgba(56, 189, 248, 0.5);
    background: rgba(56, 189, 248, 0.12);
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.14);
  }

  .vh-tt-calendar-scroll {
    width: 100%;
    overflow-x: auto;
    border-radius: 12px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: #090d16;
  }

  .vh-tt-calendar {
    min-width: 780px;
    width: 100%;
    display: flex;
    flex-direction: column;
  }

  .vh-tt-head-row {
    display: grid;
    border-bottom: 1px solid rgba(148, 163, 184, 0.14);
    background: rgba(17, 24, 39, 0.78);
  }

  .vh-tt-axis-head {
    padding: 10px 8px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #64748b;
    display: flex;
    align-items: center;
    justify-content: center;
    border-right: 1px solid rgba(148, 163, 184, 0.12);
  }

  .vh-tt-day-head {
    padding: 10px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-right: 1px solid rgba(148, 163, 184, 0.1);
    transition: background-color 150ms ease;
  }

  .vh-tt-day-head:last-child {
    border-right: none;
  }

  .vh-tt-day-head.is-today {
    background: linear-gradient(180deg, rgba(16, 185, 129, 0.14), rgba(6, 182, 212, 0.06));
    box-shadow: inset 0 -2px 0 #34d399;
  }

  .vh-tt-day-name {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .vh-tt-day-short {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #f1f5f9;
  }

  .vh-tt-day-full {
    font-size: 10.5px;
    color: #94a3b8;
  }

  .vh-tt-pill {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .vh-tt-pill-today {
    background: rgba(16, 185, 129, 0.2);
    border: 1px solid rgba(52, 211, 153, 0.45);
    color: #34d399;
    box-shadow: 0 0 10px rgba(16, 185, 129, 0.18);
  }

  .vh-tt-pill-live {
    background: rgba(34, 197, 94, 0.22);
    color: #4ade80;
    border: 1px solid rgba(74, 222, 128, 0.35);
  }

  .vh-tt-pill-next {
    background: rgba(56, 189, 248, 0.18);
    color: #7dd3fc;
    border: 1px solid rgba(56, 189, 248, 0.32);
  }

  .vh-tt-body {
    display: grid;
    position: relative;
  }

  .vh-tt-axis {
    position: relative;
    border-right: 1px solid rgba(148, 163, 184, 0.12);
    background: rgba(17, 24, 39, 0.45);
  }

  .vh-tt-hour-label {
    position: absolute;
    left: 0;
    right: 6px;
    transform: translateY(-50%);
    text-align: right;
    font-size: 10.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: #64748b;
    pointer-events: none;
  }

  .vh-tt-hour-label.is-first {
    transform: translateY(4px);
  }

  .vh-tt-now-pill {
    position: absolute;
    right: 4px;
    transform: translateY(-50%);
    z-index: 6;
    padding: 2px 6px;
    border-radius: 6px;
    background: #f43f5e;
    color: #ffffff;
    font-size: 10px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    box-shadow: 0 0 12px rgba(244, 63, 94, 0.55);
  }

  .vh-tt-day-col {
    position: relative;
    border-right: 1px solid rgba(148, 163, 184, 0.09);
    background: transparent;
  }

  .vh-tt-day-col:last-child {
    border-right: none;
  }

  .vh-tt-day-col.is-today {
    background: rgba(16, 185, 129, 0.025);
  }

  .vh-tt-hour-line {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: rgba(148, 163, 184, 0.08);
    pointer-events: none;
  }

  .vh-tt-now-line {
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: #f43f5e;
    box-shadow: 0 0 10px rgba(244, 63, 94, 0.75);
    z-index: 5;
    pointer-events: none;
  }

  .vh-tt-now-line::before {
    content: '';
    position: absolute;
    left: -4px;
    top: -3px;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #f43f5e;
    box-shadow: 0 0 8px rgba(244, 63, 94, 0.9);
  }

  .vh-tt-now-trace {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: rgba(244, 63, 94, 0.22);
    z-index: 4;
    pointer-events: none;
  }

  .vh-tt-block {
    position: absolute;
    z-index: 2;
    border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-left-width: 3.5px;
    border-left-style: solid;
    padding: 7px 9px;
    text-align: left;
    color: #f8fafc;
    cursor: pointer;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 3px;
    backdrop-filter: blur(8px);
    transition: transform 150ms ease, box-shadow 150ms ease, filter 150ms ease;
    font-family: inherit;
  }

  .vh-tt-block:hover {
    z-index: 4;
    transform: translateY(-1px);
    filter: brightness(1.08);
    box-shadow: 0 8px 20px rgba(2, 6, 23, 0.45);
  }

  .vh-tt-block.is-live {
    box-shadow: 0 0 0 1px rgba(74, 222, 128, 0.45), 0 6px 18px rgba(34, 197, 94, 0.16);
  }

  .vh-tt-block-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
    width: 100%;
  }

  .vh-tt-block-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #f8fafc;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    flex: 1 1 auto;
  }

  .vh-tt-block-mid {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
  }

  .vh-tt-block-time {
    font-size: 11px;
    font-weight: 600;
    color: #cbd5e1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .vh-tt-block-foot {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .vh-tt-room-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 6px;
    border-radius: 5px;
    background: rgba(15, 23, 42, 0.28);
    border: 0;
    color: #e2e8f0;
    font-size: 10.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
    flex-shrink: 0;
  }

  .vh-tt-block-faculty {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 10.5px;
    font-weight: 500;
    color: #cbd5e1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .vh-tt-kind-THEORY {
    background: rgba(56, 189, 248, 0.18);
    color: #7dd3fc;
  }

  .vh-tt-kind-LAB {
    background: rgba(16, 185, 129, 0.2);
    color: #6ee7b7;
  }

  .vh-tt-kind-PROJECT,
  .vh-tt-kind-OTHER {
    background: rgba(245, 158, 11, 0.2);
    color: #fcd34d;
  }

  .vh-tt-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1200;
    background: rgba(2, 6, 23, 0.62);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .vh-tt-detail-card {
    width: min(100%, 420px);
    border-radius: 14px;
    border: 1px solid rgba(148, 163, 184, 0.2);
    border-top-width: 3px;
    background: rgba(17, 24, 39, 0.96);
    backdrop-filter: blur(18px);
    color: #f1f5f9;
    padding: 18px;
    box-shadow: 0 24px 48px rgba(2, 6, 23, 0.65);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .vh-tt-detail-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .vh-tt-detail-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }

  .vh-tt-detail-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.35;
    color: #f8fafc;
  }

  .vh-tt-detail-code {
    margin-top: 2px;
    font-size: 12px;
    font-weight: 600;
    color: #94a3b8;
  }

  .vh-tt-close-btn {
    border: 1px solid rgba(148, 163, 184, 0.2);
    background: rgba(148, 163, 184, 0.08);
    color: #cbd5e1;
    border-radius: 8px;
    width: 30px;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
  }

  .vh-tt-close-btn:hover {
    background: rgba(248, 113, 113, 0.16);
    border-color: rgba(248, 113, 113, 0.45);
    color: #fecaca;
  }

  .vh-tt-detail-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .vh-tt-detail-item {
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.12);
    background: rgba(9, 13, 22, 0.72);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .vh-tt-detail-item.is-wide {
    grid-column: 1 / -1;
  }

  .vh-tt-detail-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #64748b;
  }

  .vh-tt-detail-val {
    font-size: 12.5px;
    font-weight: 600;
    color: #f1f5f9;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .vh-tt-root[data-theme="light"] {
    background: #ffffff;
    color: #0f172a;
    border-color: #e2e8f0;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-title {
    color: #0f172a;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-meta {
    color: #64748b;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-status-pill {
    border-color: rgba(2, 132, 199, 0.32);
    background: rgba(14, 165, 233, 0.1);
    color: #0369a1;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-status-pill.is-live {
    border-color: rgba(22, 163, 74, 0.38);
    background: rgba(34, 197, 94, 0.12);
    color: #15803d;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-filters {
    background: #f1f5f9;
    border-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-filter-btn {
    color: #475569;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-filter-btn:hover {
    color: #0f172a;
    background: rgba(15, 23, 42, 0.06);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-filter-btn[aria-pressed="true"] {
    background: #ffffff;
    border-color: #cbd5e1;
    color: #0f172a;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-btn {
    background: #f8fafc;
    border-color: #cbd5e1;
    color: #0f172a;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-btn:hover {
    border-color: #0284c7;
    background: rgba(14, 165, 233, 0.08);
    box-shadow: none;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-calendar-scroll {
    background: #f8fafc;
    border-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-head-row {
    background: #f1f5f9;
    border-bottom-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-axis-head {
    color: #475569;
    border-right-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-head {
    border-right-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-head.is-today {
    background: linear-gradient(180deg, rgba(16, 185, 129, 0.14), rgba(6, 182, 212, 0.04));
    box-shadow: inset 0 -2px 0 #10b981;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-short {
    color: #0f172a;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-full {
    color: #475569;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-pill-today {
    background: rgba(16, 185, 129, 0.14);
    border-color: rgba(16, 185, 129, 0.36);
    color: #047857;
    box-shadow: none;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-axis {
    background: #f8fafc;
    border-right-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-hour-label {
    color: #64748b;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-col {
    border-right-color: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-day-col.is-today {
    background: rgba(16, 185, 129, 0.04);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-hour-line {
    background: #e2e8f0;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-block {
    color: #0f172a;
    backdrop-filter: none;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-block:hover {
    filter: brightness(0.97);
    box-shadow: 0 6px 16px rgba(15, 23, 42, 0.12);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-block-title {
    color: #0f172a;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-block-time {
    color: #334155;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-room-pill {
    background: rgba(255, 255, 255, 0.84);
    border-color: rgba(15, 23, 42, 0.12);
    color: #1e293b;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-kind-THEORY {
    background: rgba(14, 165, 233, 0.14);
    color: #0369a1;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-kind-LAB {
    background: rgba(16, 185, 129, 0.16);
    color: #047857;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-kind-PROJECT,
  .vh-tt-root[data-theme="light"] .vh-tt-kind-OTHER {
    background: rgba(245, 158, 11, 0.18);
    color: #b45309;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-pill-live {
    background: rgba(34, 197, 94, 0.16);
    color: #15803d;
    border-color: rgba(22, 163, 74, 0.32);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-pill-next {
    background: rgba(14, 165, 233, 0.14);
    color: #0369a1;
    border-color: rgba(2, 132, 199, 0.28);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-modal-backdrop {
    background: rgba(15, 23, 42, 0.45);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-detail-card {
    background: #ffffff;
    border-color: #e2e8f0;
    color: #0f172a;
    box-shadow: 0 24px 48px rgba(15, 23, 42, 0.18);
  }

  .vh-tt-root[data-theme="light"] .vh-tt-detail-title,
  .vh-tt-root[data-theme="light"] .vh-tt-detail-val {
    color: #0f172a;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-detail-code {
    color: #475569;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-close-btn {
    border-color: #cbd5e1;
    background: #f1f5f9;
    color: #334155;
  }

  .vh-tt-root[data-theme="light"] .vh-tt-detail-item {
    border-color: #e2e8f0;
    background: #f8fafc;
  }

  .vh-gap {
    position: absolute;
    left: 4px;
    right: 4px;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    pointer-events: none;
    box-sizing: border-box;
    border: 1px dashed rgba(70, 196, 184, 0.6);
    background: repeating-linear-gradient(
      135deg,
      rgba(70, 196, 184, 0.12) 0 8px,
      rgba(70, 196, 184, 0.03) 8px 16px
    );
    color: #7ee8dc;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    overflow: hidden;
    white-space: nowrap;
  }

  .vh-tt-root[data-theme="light"] .vh-gap {
    border-color: rgba(13, 148, 136, 0.52);
    background: repeating-linear-gradient(
      135deg,
      rgba(20, 184, 166, 0.12) 0 8px,
      rgba(20, 184, 166, 0.03) 8px 16px
    );
    color: #0f766e;
  }
`;

interface CoursePalette {
  accent: string;
  bg: string;
  border: string;
}

const COURSE_PALETTES_DARK: readonly CoursePalette[] = [
  { accent: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)', border: 'rgba(59, 130, 246, 0.36)' },
  { accent: '#10b981', bg: 'rgba(16, 185, 129, 0.15)', border: 'rgba(16, 185, 129, 0.36)' },
  { accent: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.16)', border: 'rgba(139, 92, 246, 0.38)' },
  { accent: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.36)' },
  { accent: '#f43f5e', bg: 'rgba(244, 63, 94, 0.15)', border: 'rgba(244, 63, 94, 0.36)' },
  { accent: '#06b6d4', bg: 'rgba(6, 182, 212, 0.15)', border: 'rgba(6, 182, 212, 0.36)' },
  { accent: '#6366f1', bg: 'rgba(99, 102, 241, 0.16)', border: 'rgba(99, 102, 241, 0.38)' },
];

const COURSE_PALETTES_LIGHT: readonly CoursePalette[] = [
  { accent: '#2563eb', bg: 'rgba(59, 130, 246, 0.10)', border: 'rgba(37, 99, 235, 0.32)' },
  { accent: '#059669', bg: 'rgba(16, 185, 129, 0.11)', border: 'rgba(5, 150, 105, 0.32)' },
  { accent: '#7c3aed', bg: 'rgba(139, 92, 246, 0.11)', border: 'rgba(124, 58, 237, 0.32)' },
  { accent: '#d97706', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(217, 119, 6, 0.34)' },
  { accent: '#e11d48', bg: 'rgba(244, 63, 94, 0.10)', border: 'rgba(225, 29, 72, 0.30)' },
  { accent: '#0891b2', bg: 'rgba(6, 182, 212, 0.11)', border: 'rgba(8, 145, 178, 0.32)' },
  { accent: '#4f46e5', bg: 'rgba(99, 102, 241, 0.11)', border: 'rgba(79, 70, 229, 0.32)' },
];

const DAY_ORDER: readonly TimetableDay[] = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
];

const JS_DAY_TO_TIMETABLE: readonly TimetableDay[] = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
];

const DAY_LABELS: Record<TimetableDay, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
};

const GRID_START_MIN = 8 * 60;
const BASE_GRID_END_MIN = 19 * 60 + 15;
const PX_PER_MINUTE = 1.4;
const AXIS_WIDTH_PX = 58;
const HOUR_MARKS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const;

type FilterKind = 'ALL' | 'THEORY' | 'LAB';

function toMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr ?? '0') * 60 + Number(mStr ?? '0');
}

function formatHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function hashCourseCode(code: string): number {
  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function buildCoursePaletteMap(
  slots: readonly TimetableSlot[],
  palettes: readonly CoursePalette[],
): Map<string, CoursePalette> {
  const uniqueCodes = [...new Set(slots.map((s) => s.courseCode))].sort();
  const usedIndices = new Set<number>();
  const map = new Map<string, CoursePalette>();

  for (const code of uniqueCodes) {
    let idx = hashCourseCode(code) % palettes.length;
    if (usedIndices.size < palettes.length) {
      while (usedIndices.has(idx)) {
        idx = (idx + 1) % palettes.length;
      }
      usedIndices.add(idx);
    }
    map.set(code, palettes[idx]!);
  }
  return map;
}

interface PositionedSlot {
  slot: TimetableSlot;
  startMins: number;
  endMins: number;
  lane: number;
  lanes: number;
}

function layoutDaySlots(daySlots: readonly TimetableSlot[]): PositionedSlot[] {
  const sorted = [...daySlots]
    .map((slot) => ({
      slot,
      startMins: toMinutes(slot.startTime),
      endMins: Math.max(toMinutes(slot.startTime) + 20, toMinutes(slot.endTime)),
    }))
    .sort((a, b) => a.startMins - b.startMins || a.endMins - b.endMins);

  const clusters: Array<typeof sorted> = [];
  let currentCluster: typeof sorted = [];
  let clusterEnd = -1;

  for (const item of sorted) {
    if (currentCluster.length === 0 || item.startMins < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMins);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMins;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const positioned: PositionedSlot[] = [];
  for (const cluster of clusters) {
    const laneEnds: number[] = [];
    const assigned: Array<{
      item: (typeof sorted)[number];
      lane: number;
    }> = [];

    for (const item of cluster) {
      let lane = laneEnds.findIndex((end) => end <= item.startMins);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endMins);
      } else {
        laneEnds[lane] = item.endMins;
      }
      assigned.push({ item, lane });
    }

    const totalLanes = Math.max(1, laneEnds.length);
    for (const entry of assigned) {
      positioned.push({
        slot: entry.item.slot,
        startMins: entry.item.startMins,
        endMins: entry.item.endMins,
        lane: entry.lane,
        lanes: totalLanes,
      });
    }
  }

  return positioned;
}

function resolveVisibleDays(
  slotsByDay: Map<TimetableDay, TimetableSlot[]>,
  todayKey: TimetableDay,
): TimetableDay[] {
  const hasMon = (slotsByDay.get('MON')?.length ?? 0) > 0;
  const hasSat = (slotsByDay.get('SAT')?.length ?? 0) > 0;
  const hasSun = (slotsByDay.get('SUN')?.length ?? 0) > 0;

  const baseWeek: TimetableDay[] =
    hasSat && !hasMon
      ? ['TUE', 'WED', 'THU', 'FRI', 'SAT']
      : hasMon && !hasSat
        ? ['MON', 'TUE', 'WED', 'THU', 'FRI']
        : ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  const set = new Set<TimetableDay>(baseWeek);
  if (hasMon) set.add('MON');
  if (hasSat) set.add('SAT');
  if (hasSun) set.add('SUN');
  if ((slotsByDay.get(todayKey)?.length ?? 0) > 0 || set.has(todayKey)) {
    set.add(todayKey);
  }

  return DAY_ORDER.filter((day) => set.has(day));
}

function matchesFilter(kind: CourseKind, filter: FilterKind): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'LAB') return kind === 'LAB';
  return kind === 'THEORY';
}

/** Persist parsed timetable slots under the viewed semester key without clobbering the live schedule. */
export async function cacheParsedTimetable(
  data: ParsedTimetableData,
  activeSemesterId?: string,
  options?: { forceActive?: boolean; now?: Date },
): Promise<void> {
  await upsertCachedTimetable(
    {
      semesterLabel: data.semesterLabel,
      ...(activeSemesterId ? { activeSemesterId } : {}),
      updatedAt: Date.now(),
      slots: data.slots,
      courses: data.courses,
    },
    options,
  );
}

const NATIVE_HIDDEN_ATTR = 'data-vh-original-hidden';
const TIMETABLE_TOGGLE_STYLE_ATTR = 'data-vtop-helper-style';
const TIMETABLE_TOGGLE_STYLE_VALUE = 'timetable-toggle';
const TIMETABLE_TOGGLE_CSS = `
[data-vh-original-hidden="true"],
html[data-vtop-dark="true"] [data-vh-original-hidden="true"],
html:not([data-vtop-dark="true"]) [data-vh-original-hidden="true"],
html[data-vtop-dark="true"] #core-container [data-vh-original-hidden="true"],
html:not([data-vtop-dark="true"]) #core-container [data-vh-original-hidden="true"] {
  display: none !important;
}
`;

function ensureOriginalHideStyle(doc: Document): void {
  const parent = doc.head ?? doc.body ?? doc.documentElement;
  if (!parent) {
    return;
  }
  const existing = doc.querySelector(
    `style[${TIMETABLE_TOGGLE_STYLE_ATTR}="${TIMETABLE_TOGGLE_STYLE_VALUE}"]`,
  );
  if (existing) {
    if (existing.textContent !== TIMETABLE_TOGGLE_CSS) {
      existing.textContent = TIMETABLE_TOGGLE_CSS;
    }
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(TIMETABLE_TOGGLE_STYLE_ATTR, TIMETABLE_TOGGLE_STYLE_VALUE);
  style.textContent = TIMETABLE_TOGGLE_CSS;
  parent.appendChild(style);
}

function getNativeTimetableTargets(doc: Document): HTMLElement[] {
  const targets = new Set<HTMLElement>();
  const isSafeTarget = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLElement &&
    el.closest('vtop-helper-timetable, [data-vtop-helper-host="true"]') === null &&
    el.querySelector('vtop-helper-timetable') === null &&
    el.querySelector('#semesterSubId') === null;

  const ttView = doc.querySelector('#ttview');
  if (isSafeTarget(ttView)) {
    targets.add(ttView);
  }

  for (const gridTable of doc.querySelectorAll('#timeTableStyle')) {
    if (
      isSafeTarget(gridTable) &&
      (ttView === null || !ttView.contains(gridTable))
    ) {
      const gridWrapper = gridTable.closest('.table-responsive, .fixedTableContainer');
      targets.add(isSafeTarget(gridWrapper) ? gridWrapper : gridTable);
    }
  }

  return [...targets];
}

/** Show or hide VTOP's native timetable tables/wrappers reliably without hiding our widget. */
export function setNativeTimetableVisibility(doc: Document, show: boolean): void {
  ensureOriginalHideStyle(doc);
  const targets = getNativeTimetableTargets(doc);

  if (show) {
    for (const prev of doc.querySelectorAll(`[${NATIVE_HIDDEN_ATTR}]`)) {
      if (prev instanceof HTMLElement) {
        prev.removeAttribute(NATIVE_HIDDEN_ATTR);
        prev.style.removeProperty('display');
      }
    }
    for (const el of targets) {
      el.removeAttribute(NATIVE_HIDDEN_ATTR);
      el.style.removeProperty('display');
    }
    return;
  }

  for (const el of targets) {
    el.setAttribute(NATIVE_HIDDEN_ATTR, 'true');
    el.style.setProperty('display', 'none', 'important');
  }
}

export interface TimetableGridProps {
  doc: Document;
  data: ParsedTimetableData;
  settings: ExtensionSettings;
  now?: Date;
}

/** Proportional time-blocked weekly timetable rendered inside Shadow DOM with per-course accents and detail popover. */
export function TimetableGrid({
  doc,
  data,
  settings,
  now,
}: TimetableGridProps) {
  const [filter, setFilter] = useState<FilterKind>('ALL');
  const [selectedSlot, setSelectedSlot] = useState<TimetableSlot | null>(null);
  const [showOriginal, setShowOriginal] = useState<boolean>(settings.showNativeTimetable);
  const [gapsOn, setGapsOn] = useState<boolean>(false);
  const [clockNow, setClockNow] = useState<Date>(() => now ?? new Date());

  useEffect(() => {
    if (now !== undefined) {
      return;
    }
    const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) {
      return;
    }
    setClockNow(new Date());
    const id = win.setInterval(() => {
      setClockNow(new Date());
    }, 30_000);
    return () => {
      win.clearInterval(id);
    };
  }, [doc, now]);

  const effectiveNow = now ?? clockNow;

  useEffect(() => {
    setShowOriginal(settings.showNativeTimetable);
  }, [settings.showNativeTimetable]);

  useEffect(() => {
    setNativeTimetableVisibility(doc, showOriginal);
    if (showOriginal || typeof MutationObserver === 'undefined') {
      return;
    }
    const observeRoot =
      doc.querySelector('#getStudentDetails, #loadMyFragment') ??
      doc.body ??
      doc.documentElement;
    if (!observeRoot) {
      return;
    }
    const observer = new MutationObserver(() => {
      setNativeTimetableVisibility(doc, false);
    });
    observer.observe(observeRoot, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, [doc, showOriginal]);

  useEffect(() => {
    if (!selectedSlot) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedSlot(null);
      }
    };
    doc.addEventListener('keydown', handleKeyDown);
    return () => {
      doc.removeEventListener('keydown', handleKeyDown);
    };
  }, [doc, selectedSlot]);

  const todayKey = JS_DAY_TO_TIMETABLE[effectiveNow.getDay()] ?? 'MON';
  const nowMinutes = effectiveNow.getHours() * 60 + effectiveNow.getMinutes();

  const allSlotsByDay = new Map<TimetableDay, TimetableSlot[]>();
  const filteredSlotsByDay = new Map<TimetableDay, TimetableSlot[]>();

  for (const slot of data.slots) {
    const allList = allSlotsByDay.get(slot.day) ?? [];
    allList.push(slot);
    allSlotsByDay.set(slot.day, allList);

    if (matchesFilter(slot.courseType, filter)) {
      const filteredList = filteredSlotsByDay.get(slot.day) ?? [];
      filteredList.push(slot);
      filteredSlotsByDay.set(slot.day, filteredList);
    }
  }

  for (const list of allSlotsByDay.values()) {
    list.sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  }

  const isDark = settings.features.darkMode;
  const activePalettes = isDark ? COURSE_PALETTES_DARK : COURSE_PALETTES_LIGHT;
  const visibleDays = resolveVisibleDays(allSlotsByDay, todayKey);
  const coursePalettes = buildCoursePaletteMap(data.slots, activePalettes);

  const maxSlotEnd = data.slots.reduce(
    (max, slot) => Math.max(max, toMinutes(slot.endTime)),
    BASE_GRID_END_MIN,
  );
  const gridEndMin = Math.max(BASE_GRID_END_MIN, maxSlotEnd);
  const gridHeightPx = Math.round((gridEndMin - GRID_START_MIN) * PX_PER_MINUTE);

  const todaySlots = allSlotsByDay.get(todayKey) ?? [];
  const liveSlot = todaySlots.find((s) => {
    const start = toMinutes(s.startTime);
    const end = toMinutes(s.endTime);
    return nowMinutes >= start && nowMinutes < end;
  });
  const nextSlot = todaySlots.find((s) => toMinutes(s.startTime) > nowMinutes);

  const showNowIndicator =
    todayKey !== 'SUN' &&
    visibleDays.includes(todayKey) &&
    nowMinutes >= GRID_START_MIN &&
    nowMinutes <= gridEndMin;
  const nowTopPx = Math.round((nowMinutes - GRID_START_MIN) * PX_PER_MINUTE);

  const gridTemplateColumns = `${AXIS_WIDTH_PX}px repeat(${visibleDays.length}, minmax(136px, 1fr))`;

  const toggleNative = () => {
    const nextShow = !showOriginal;
    setShowOriginal(nextShow);
    setNativeTimetableVisibility(doc, nextShow);
    void updateSettings({ showNativeTimetable: nextShow });
  };

  return (
    <section
      className="vh-tt-root"
      data-theme={isDark ? 'dark' : 'light'}
      aria-label="Redesigned Weekly Timetable"
    >
      <div className="vh-tt-header">
        <div className="vh-tt-title-wrap">
          <div className="vh-tt-title-row">
            <h2 className="vh-tt-title">Weekly Schedule</h2>
            {todaySlots.length > 0 && (
              <span
                className={`vh-tt-status-pill ${liveSlot ? 'is-live' : ''}`}
                data-testid="tt-status-pill"
              >
                <span className="vh-tt-status-dot" aria-hidden="true" />
                {liveSlot
                  ? `Live: ${liveSlot.courseCode} • ${liveSlot.startTime}–${liveSlot.endTime}`
                  : nextSlot
                    ? `Up Next: ${nextSlot.courseCode} • ${nextSlot.startTime}`
                    : `Today: ${todaySlots.length} classes complete`}
              </span>
            )}
          </div>
          <p className="vh-tt-meta">
            {data.semesterLabel ?? 'Registered Semester'} • {data.totalCredits.toFixed(1)} Credits • {data.slots.length} Sessions
          </p>
        </div>

        <div className="vh-tt-controls">
          <div className="vh-tt-filters" role="group" aria-label="Filter schedule by course type">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'THEORY', label: 'Theory' },
                { id: 'LAB', label: 'Lab' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="vh-tt-filter-btn"
                aria-pressed={filter === opt.id}
                onClick={() => setFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button type="button" className="vh-tt-btn" onClick={toggleNative}>
            {showOriginal
              ? 'Hide Original Table'
              : 'Show Original Table'}
          </button>
          <button
            type="button"
            className="vh-tt-btn"
            data-vh-tt-tool="export"
            title="Download your timetable as a calendar file"
            onClick={() =>
              void exportTimetableIcs({
                slots: data.slots,
                doc,
                now: effectiveNow,
              })
            }
          >
            Export .ics
          </button>
          <button
            type="button"
            className="vh-tt-btn"
            data-vh-tt-tool="gaps"
            aria-pressed={gapsOn}
            title="Highlight free time between classes"
            onClick={() => setGapsOn((prev) => !prev)}
          >
            {gapsOn ? 'Free gaps: On' : 'Find free gaps'}
          </button>
        </div>
      </div>

      <div className="vh-tt-calendar-scroll">
        <div className="vh-tt-calendar">
          <div className="vh-tt-head-row" style={{ gridTemplateColumns }}>
            <div className="vh-tt-axis-head">Time</div>
            {visibleDays.map((day) => {
              const isToday = day === todayKey;
              return (
                <div
                  key={day}
                  className={`vh-tt-day-head ${isToday ? 'is-today' : ''}`}
                  data-day-col={day}
                >
                  <div className="vh-tt-day-name">
                    <span className="vh-tt-day-short">{day}</span>
                    <span className="vh-tt-day-full">{DAY_LABELS[day]}</span>
                  </div>
                  {isToday && (
                    <span className="vh-tt-pill vh-tt-pill-today">Today</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="vh-tt-body" style={{ gridTemplateColumns }}>
            <div className="vh-tt-axis" style={{ height: `${gridHeightPx}px` }}>
              {HOUR_MARKS.map((hour, idx) => {
                const topPx = Math.round((hour * 60 - GRID_START_MIN) * PX_PER_MINUTE);
                return (
                  <span
                    key={hour}
                    className={`vh-tt-hour-label ${idx === 0 ? 'is-first' : ''}`}
                    style={{ top: `${topPx}px` }}
                  >
                    {`${String(hour).padStart(2, '0')}:00`}
                  </span>
                );
              })}

              {showNowIndicator && (
                <span
                  className="vh-tt-now-pill"
                  data-testid="tt-now-pill"
                  style={{ top: `${nowTopPx}px` }}
                >
                  {formatHHMM(effectiveNow)}
                </span>
              )}
            </div>

            {visibleDays.map((day) => {
              const isToday = day === todayKey;
              const dayFilteredSlots = filteredSlotsByDay.get(day) ?? [];
              const positionedSlots = layoutDaySlots(dayFilteredSlots);
              const dayGaps = gapsOn ? findFreeGaps(dayFilteredSlots) : [];

              return (
                <div
                  key={day}
                  className={`vh-tt-day-col ${isToday ? 'is-today' : ''}`}
                  style={{ height: `${gridHeightPx}px` }}
                >
                  {HOUR_MARKS.map((hour) => {
                    const topPx = Math.round(
                      (hour * 60 - GRID_START_MIN) * PX_PER_MINUTE,
                    );
                    return (
                      <div
                        key={hour}
                        className="vh-tt-hour-line"
                        style={{ top: `${topPx}px` }}
                      />
                    );
                  })}

                  {showNowIndicator &&
                    (isToday ? (
                      <div
                        className="vh-tt-now-line"
                        data-testid="tt-now-line"
                        style={{ top: `${nowTopPx}px` }}
                      />
                    ) : (
                      <div
                        className="vh-tt-now-trace"
                        style={{ top: `${nowTopPx}px` }}
                      />
                    ))}

                  {dayGaps.map((g) => {
                    const topPx =
                      Math.round((g.startMins - GRID_START_MIN) * PX_PER_MINUTE) + 2;
                    const heightPx = Math.max(
                      0,
                      Math.round((g.endMins - g.startMins) * PX_PER_MINUTE) - 4,
                    );
                    return (
                      <div
                        key={`${day}-gap-${g.startMins}-${g.endMins}`}
                        className="vh-gap"
                        style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                      >
                        Free · {formatDuration(g.minutes)}
                      </div>
                    );
                  })}

                  {positionedSlots.map(({ slot, startMins, endMins, lane, lanes }) => {
                    const topPx = Math.round((startMins - GRID_START_MIN) * PX_PER_MINUTE);
                    const heightPx = Math.round((endMins - startMins) * PX_PER_MINUTE);
                    const isLive =
                      isToday && nowMinutes >= startMins && nowMinutes < endMins;
                    const isNext = !isLive && isToday && nextSlot === slot;
                    const palette =
                      coursePalettes.get(slot.courseCode) ?? activePalettes[0]!;
                    const widthExpr =
                      lanes === 1
                        ? 'calc(100% - 8px)'
                        : `calc(${100 / lanes}% - 6px)`;
                    const leftExpr =
                      lanes === 1
                        ? '4px'
                        : `calc(${(lane / lanes) * 100}% + 3px)`;

                    return (
                      <button
                        key={`${slot.day}-${slot.slot}-${slot.startTime}-${slot.courseCode}`}
                        type="button"
                        className={`vh-tt-block ${isLive ? 'is-live' : ''}`}
                        data-slot-id={`${slot.day}-${slot.slot}-${slot.startTime}`}
                        data-active-slot={isLive ? 'true' : undefined}
                        style={{
                          top: `${topPx}px`,
                          height: `${heightPx}px`,
                          left: leftExpr,
                          width: widthExpr,
                          backgroundColor: palette.bg,
                          borderColor: palette.border,
                          borderLeftColor: palette.accent,
                        }}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        <div className="vh-tt-block-top">
                          <span className="vh-tt-block-title">
                            {slot.courseCode} · {slot.courseTitle}
                          </span>
                          <span className={`vh-tt-pill vh-tt-kind-${slot.courseType}`}>
                            {slot.courseType}
                          </span>
                        </div>

                        <div className="vh-tt-block-mid">
                          <span className="vh-tt-block-time">
                            {slot.startTime} – {slot.endTime}
                          </span>
                          {isLive && (
                            <span className="vh-tt-pill vh-tt-pill-live">Live</span>
                          )}
                          {isNext && (
                            <span className="vh-tt-pill vh-tt-pill-next">Next</span>
                          )}
                        </div>

                        <div className="vh-tt-block-foot">
                          <span className="vh-tt-room-pill">
                            {slot.venue ? `${slot.venue} • ${slot.slot}` : slot.slot}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {selectedSlot && (
        <div
          className="vh-tt-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedSlot(null);
            }
          }}
        >
          <div
            className="vh-tt-detail-card"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedSlot.courseCode} class details`}
            style={{
              borderTopColor: (
                coursePalettes.get(selectedSlot.courseCode) ?? activePalettes[0]!
              ).accent,
            }}
          >
            <div className="vh-tt-detail-head">
              <div>
                <div className="vh-tt-detail-badges">
                  <span className={`vh-tt-pill vh-tt-kind-${selectedSlot.courseType}`}>
                    {selectedSlot.courseType}
                  </span>
                </div>
                <h3 className="vh-tt-detail-title">{selectedSlot.courseTitle}</h3>
                <div className="vh-tt-detail-code">{selectedSlot.courseCode}</div>
              </div>
              <button
                type="button"
                className="vh-tt-close-btn"
                aria-label="Close"
                onClick={() => setSelectedSlot(null)}
              >
                ✕
              </button>
            </div>

            <div className="vh-tt-detail-grid">
              <div className="vh-tt-detail-item">
                <span className="vh-tt-detail-label">Day &amp; Time</span>
                <span className="vh-tt-detail-val">
                  {DAY_LABELS[selectedSlot.day]} • {selectedSlot.startTime} –{' '}
                  {selectedSlot.endTime}
                </span>
              </div>
              <div className="vh-tt-detail-item">
                <span className="vh-tt-detail-label">Slot</span>
                <span className="vh-tt-detail-val">{selectedSlot.slot}</span>
              </div>
              <div className="vh-tt-detail-item">
                <span className="vh-tt-detail-label">Venue</span>
                <span className="vh-tt-detail-val">{selectedSlot.venue || '—'}</span>
              </div>
              <div className="vh-tt-detail-item">
                <span className="vh-tt-detail-label">Type</span>
                <span className="vh-tt-detail-val">{selectedSlot.courseType}</span>
              </div>
              <div className="vh-tt-detail-item is-wide">
                <span className="vh-tt-detail-label">Faculty</span>
                <span className="vh-tt-detail-val">{selectedSlot.faculty || '—'}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export interface TimetableMountHandle {
  update: (nextSettings: ExtensionSettings) => void;
  unmount: () => void;
  isConnected: () => boolean;
}

const timetableMountState = createDocumentMountState();

/**
 * Parse and mount the redesigned weekly timetable directly above VTOP's original
 * slot-grid (#ttview) and below the Registered Courses list inside Shadow DOM.
 * Serialized per Document so concurrent or repeated mounts never stack twice.
 * Returns null cleanly when the timetable has no rendered grid yet, leaving VTOP untouched.
 */
export function mountTimetableUi(
  ctx: ContentScriptContext,
  doc: Document,
  initialSettings: ExtensionSettings,
): Promise<TimetableMountHandle | null> {
  return mountDocumentSingleton(
    timetableMountState,
    'vtop-helper-timetable',
    ctx,
    doc,
    async (isStale) => {
      const parsed = parseTimetable(doc);
      if (!parsed.ok || parsed.data.slots.length === 0) {
        setNativeTimetableVisibility(doc, true);
        return null;
      }

      const nativeAnchor = doc.querySelector('#ttview');
      if (!nativeAnchor) {
        return null;
      }

      const semSelect = doc.querySelector('#studentTimeTable #semesterSubId, #semesterSubId');
      const activeSemId =
        (semSelect instanceof HTMLSelectElement && semSelect.value
          ? semSelect.value
          : undefined) ??
        parsed.data.semesterId ??
        undefined;
      await cacheParsedTimetable(parsed.data, activeSemId);

      let latestSettings = initialSettings;
      let rootContainer: HTMLElement | null = null;
      let hostEl: HTMLElement | null = null;

      const renderGrid = () => {
        if (!rootContainer) {
          return;
        }
        setNativeTimetableVisibility(doc, latestSettings.showNativeTimetable);
        render(
          <TimetableGrid
            doc={doc}
            data={parsed.data}
            settings={latestSettings}
          />,
          rootContainer,
        );
      };

      const ui: ShadowRootContentScriptUi<HTMLElement> = await createShadowRootUi(ctx, {
        name: 'vtop-helper-timetable',
        position: 'inline',
        anchor: nativeAnchor,
        append: 'before',
        css: TIMETABLE_SHADOW_CSS,
        isolateEvents: true,
        onMount(container, _shadow, shadowHost) {
          shadowHost.dataset.vtopHelperHost = 'true';
          hostEl = shadowHost;
          rootContainer = container;
          renderGrid();
          return container;
        },
        onRemove(container) {
          setNativeTimetableVisibility(doc, true);
          if (container) {
            render(null, container);
          }
          rootContainer = null;
          hostEl = null;
        },
      });

      if (isStale()) {
        return null;
      }

      return {
        mount: () => ui.mount(),
        remove: () => ui.remove(),
        isConnected: () => hostEl?.isConnected ?? false,
        update: (nextSettings) => {
          latestSettings = nextSettings;
          renderGrid();
        },
      };
    },
  );
}
