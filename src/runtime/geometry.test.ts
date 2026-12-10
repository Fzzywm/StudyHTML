import { describe, expect, it } from 'vitest';
import {
  captureAnchoredBodyPoint,
  captureBodyPoint,
  captureNotePoint,
  distanceToSegment,
  mapAnchoredBodyPoint,
  mapBodyPoint,
  mapNotePoint,
} from './geometry';

const rect = { left: 100, top: -200, width: 800, height: 1200 };

describe('fixed logical coordinates', () => {
  it('maps body points through a fixed logical width and anchor offset', () => {
    const point = captureBodyPoint(
      250,
      100,
      { contentRect: rect, logicalWidth: 980, anchorId: 'a1', anchorRect: { left: 120, top: -150, width: 700, height: 300 } },
      0.7,
    );
    expect(point.x).toBeCloseTo(150 / 980);
    expect(point.y).toBeCloseTo(300);
    expect(point.anchorY).toBeCloseTo(250);
    expect(mapBodyPoint(point, { contentRect: rect, logicalWidth: 980, anchorId: 'a1', anchorRect: { left: 120, top: -150, width: 700, height: 300 } })).toEqual({
      x: 250,
      y: 100,
    });
  });

  it('maps new body points relative to the resized anchor box', () => {
    const original = {
      contentRect: rect,
      logicalWidth: 980,
      anchorId: 'paragraph',
      anchorRect: { left: 120, top: -150, width: 700, height: 300 },
    };
    const point = captureAnchoredBodyPoint(250, 100, original, 0.7);
    expect(point.anchorX).toBeCloseTo(130 / 700);
    expect(point.anchorOffsetY).toBeCloseTo(250 / 300);

    const resized = {
      ...original,
      anchorRect: { left: 80, top: -100, width: 1000, height: 400 },
    };
    const mapped = mapAnchoredBodyPoint(point, resized);
    expect(mapped.x - resized.anchorRect.left).toBeCloseTo((130 / 700) * 1000);
    expect(mapped.y - resized.anchorRect.top).toBeCloseTo((250 / 300) * 400);
  });

  it('falls back to fixed-width mapping when anchor-relative metadata is unavailable', () => {
    const layout = {
      contentRect: rect,
      logicalWidth: 980,
      anchorId: 'paragraph',
      anchorRect: { left: 120, top: -150, width: 700, height: 300 },
    };
    const point = captureBodyPoint(
      250,
      100,
      layout,
      0.7,
    );
    expect(mapAnchoredBodyPoint(point, layout)).toEqual(mapBodyPoint(point, layout));
  });

  it('maps note points to a fixed 980 by 1400 canvas', () => {
    const noteRect = { left: 20, top: 40, width: 490, height: 700 };
    const point = captureNotePoint(265, 390, noteRect, 980, 1400, 0.4);
    expect(point).toEqual({ x: 490, y: 700, pressure: 0.4 });
    expect(mapNotePoint(point, noteRect, 980, 1400)).toEqual({ x: 265, y: 390 });
  });

  it('measures eraser hits against line segments', () => {
    expect(distanceToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(distanceToSegment({ x: 12, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(2);
  });
});
