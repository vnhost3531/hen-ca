import { describe, expect, it } from 'vitest';
import { reminderWindow } from './reminderWindow.js';

describe('reminder window',()=>{
  it('claims events between 19 and 21 minutes ahead',()=>{const now=1_700_000_000_000;const window=reminderWindow(now);expect(window.start.toMillis()).toBe(now+19*60000);expect(window.end.toMillis()).toBe(now+21*60000)});
  it('creates an ordered two-minute query window',()=>{const window=reminderWindow(Date.now());expect(window.end.toMillis()-window.start.toMillis()).toBe(120000)});
});
