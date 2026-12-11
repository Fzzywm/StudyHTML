import { describe, expect, it } from 'vitest';
import { createSession, isProtocolMessage, isRuntimeHello, isRuntimeUnload, isStroke } from './protocol';

describe('reader protocol', () => {
  it('creates unique session ids', () => {
    expect(createSession()).not.toBe(createSession());
  });

  it('accepts a runtime hello only for the expected session and nonce', () => {
    const sessionId = createSession();
    const hello = { v: 1, type: 'STUDYHTML_HELLO', sessionId, nonce: 'nonce-1' };

    expect(isRuntimeHello(hello, sessionId, 'nonce-1')).toBe(true);
    expect(isRuntimeHello(hello, createSession(), 'nonce-1')).toBe(false);
    expect(isRuntimeHello(hello, sessionId, 'nonce-2')).toBe(false);
    expect(isRuntimeHello({ ...hello, type: 'STUDYHTML_INIT' }, sessionId, 'nonce-1')).toBe(false);
  });

  it('accepts a runtime unload only for the expected session and nonce without a payload', () => {
    const sessionId = createSession();
    const unload = { v: 1, type: 'DOCUMENT_UNLOAD', sessionId, nonce: 'nonce-1' };

    expect(isRuntimeUnload(unload, sessionId, 'nonce-1')).toBe(true);
    expect(isRuntimeUnload(unload, createSession(), 'nonce-1')).toBe(false);
    expect(isRuntimeUnload(unload, sessionId, 'nonce-2')).toBe(false);
    expect(isRuntimeUnload({ ...unload, payload: {} }, sessionId, 'nonce-1')).toBe(false);
  });

  it('accepts a known operation for the current session', () => {
    const sessionId = createSession();
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'SET_MODE', payload: { mode: 'smart' } },
        sessionId,
        ['SET_MODE'],
      ),
    ).toBe(true);
  });

  it('rejects a message from another session', () => {
    const sessionId = createSession();
    expect(
      isProtocolMessage(
        { v: 1, sessionId: createSession(), type: 'SET_MODE', payload: { mode: 'smart' } },
        sessionId,
        ['SET_MODE'],
      ),
    ).toBe(false);
  });

  it('rejects unknown operations and malformed payloads', () => {
    const sessionId = createSession();
    expect(isProtocolMessage({ v: 1, sessionId, type: 'DROP_DATABASE' }, sessionId, ['SET_MODE'])).toBe(false);
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'SET_MODE', payload: { mode: 'admin' } },
        sessionId,
        ['SET_MODE'],
      ),
    ).toBe(false);
  });

  it('accepts progress restoration only with finite scroll coordinates', () => {
    const sessionId = createSession();
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'RESTORE_PROGRESS', payload: { scrollY: 240, ratio: 0.2 } },
        sessionId,
        ['RESTORE_PROGRESS'],
      ),
    ).toBe(true);
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'RESTORE_PROGRESS', payload: { scrollY: Number.NaN, ratio: 0.2 } },
        sessionId,
        ['RESTORE_PROGRESS'],
      ),
    ).toBe(false);
  });

  it('accepts a progress refresh request only without a payload', () => {
    const sessionId = createSession();
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'REQUEST_PROGRESS' },
        sessionId,
        ['REQUEST_PROGRESS'],
      ),
    ).toBe(true);
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type: 'REQUEST_PROGRESS', payload: {} },
        sessionId,
        ['REQUEST_PROGRESS'],
      ),
    ).toBe(false);
  });

  it('accepts active-input cancellation only without a payload for the current protocol session', () => {
    const sessionId = createSession();
    const type = 'CANCEL_ACTIVE_INPUT' as never;

    expect(isProtocolMessage(
      { v: 1, sessionId, type },
      sessionId,
      [type],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type, payload: {} },
      sessionId,
      [type],
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 2, sessionId, type },
      sessionId,
      [type],
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 1, sessionId: createSession(), type },
      sessionId,
      [type],
    )).toBe(false);
  });

  it('accepts an active-input cancellation receipt only without a payload', () => {
    const sessionId = createSession();
    const type = 'ACTIVE_INPUT_CANCELLED' as never;

    expect(isProtocolMessage({ v: 1, sessionId, type }, sessionId, [type])).toBe(true);
    expect(isProtocolMessage({ v: 1, sessionId, type, payload: {} }, sessionId, [type])).toBe(false);
    expect(isProtocolMessage({ v: 1, sessionId: createSession(), type }, sessionId, [type])).toBe(false);
  });

  it('requires clearing to name only persisted target stroke ids', () => {
    const sessionId = createSession();
    const type = 'CLEAR' as never;
    const valid = (payload: unknown) => isProtocolMessage(
      { v: 1, sessionId, type, payload },
      sessionId,
      [type],
    );

    expect(valid({ persisted: true, strokeIds: ['one', 'two'] })).toBe(true);
    expect(valid({ persisted: true, strokeIds: [] })).toBe(true);
    expect(valid(undefined)).toBe(false);
    expect(valid({ persisted: true })).toBe(false);
    expect(valid({ persisted: false, strokeIds: ['one'] })).toBe(false);
    expect(valid({ persisted: true, strokeIds: [''] })).toBe(false);
    expect(valid({ persisted: true, strokeIds: ['one'], extra: true })).toBe(false);
    expect(valid({ persisted: true, strokeIds: Array.from({ length: 5001 }, (_, index) => `stroke-${index}`) })).toBe(false);
  });

  it('validates update-preparation messages and active-input reporting', () => {
    const sessionId = createSession();
    const prepareType = 'PREPARE_UPDATE' as never;
    const preparedType = 'UPDATE_PREPARED' as never;
    const cancelType = 'CANCEL_UPDATE_PREPARATION' as never;

    expect(isProtocolMessage(
      { v: 1, sessionId, type: prepareType },
      sessionId,
      [prepareType],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: prepareType, payload: {} },
      sessionId,
      [prepareType],
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: preparedType, payload: { activeInput: false } },
      sessionId,
      [preparedType],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: preparedType, payload: { activeInput: 'yes' } },
      sessionId,
      [preparedType],
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: cancelType },
      sessionId,
      [cancelType],
    )).toBe(true);
  });

  it('accepts only bounded matching document-confirmation challenges', () => {
    const sessionId = createSession();
    const challenge = 'a123456789012345';
    expect(isProtocolMessage({ v: 1, sessionId, type: 'CONFIRM_DOCUMENT', payload: { challenge } }, sessionId, ['CONFIRM_DOCUMENT' as never])).toBe(true);
    expect(isProtocolMessage({ v: 1, sessionId, type: 'DOCUMENT_CONFIRMED', payload: { challenge } }, sessionId, ['DOCUMENT_CONFIRMED' as never])).toBe(true);
    expect(isProtocolMessage({ v: 1, sessionId, type: 'DOCUMENT_CONFIRMED', payload: { challenge: '' } }, sessionId, ['DOCUMENT_CONFIRMED' as never])).toBe(false);
    expect(isProtocolMessage({ v: 1, sessionId, type: 'DOCUMENT_CONFIRMED', payload: { challenge, extra: true } }, sessionId, ['DOCUMENT_CONFIRMED' as never])).toBe(false);
  });

  it('accepts only bounded eraser sizes', () => {
    const sessionId = createSession();
    const type = 'SET_ERASER_SIZE' as never;
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type, payload: { size: 48 } },
        sessionId,
        [type],
      ),
    ).toBe(true);
    expect(
      isProtocolMessage(
        { v: 1, sessionId, type, payload: { size: 100 } },
        sessionId,
        [type],
      ),
    ).toBe(false);
  });

  it('accepts diagnostics toggles only with an explicit boolean', () => {
    const sessionId = createSession();
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'SET_DIAGNOSTICS', payload: { enabled: true } },
      sessionId,
      ['SET_DIAGNOSTICS'],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'SET_DIAGNOSTICS', payload: { enabled: 'yes' } },
      sessionId,
      ['SET_DIAGNOSTICS'],
    )).toBe(false);
  });

  it('accepts white-listed runtime diagnostics and rejects content-bearing payloads', () => {
    const sessionId = createSession();
    const payload = {
      at: 123,
      runtimeVersion: 'runtime-1',
      event: 'mathjax-complete',
      counters: { renderDraft: 4, resize: 2 },
      timings: { renderDraft: { count: 4, totalMs: 8, maxMs: 3 } },
      layout: {
        viewportWidth: 1280,
        viewportHeight: 800,
        documentClientHeight: 800,
        documentClientWidth: 1280,
        documentScrollHeight: 4000,
        documentScrollWidth: 1280,
        bodyWidth: 1280,
        bodyHeight: 4000,
        bodyScrollWidth: 1280,
        bodyScrollHeight: 4000,
        contentWidth: 1200,
        contentHeight: 4000,
        contentScrollWidth: 1200,
        contentScrollHeight: 4000,
        overlayWidth: 1200,
        overlayHeight: 4000,
        overlayScrollWidth: 1200,
        overlayScrollHeight: 4000,
        lastContentOffsetTop: 0,
        lastContentBottom: 3900,
        lastContentOffsetBottom: 3900,
      },
      nodes: { body: 20000, annotation: 500, legacyLayers: 0 },
      pointers: {
        pen: { count: 10, minPressure: 0.1, maxPressure: 0.9, maxIntervalMs: 20, coalescedEvents: 4 },
      },
    };
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'DIAGNOSTICS_EVENT', payload },
      sessionId,
      ['DIAGNOSTICS_EVENT'],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'DIAGNOSTICS_EVENT', payload: { ...payload, text: 'private lesson' } },
      sessionId,
      ['DIAGNOSTICS_EVENT'],
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'DIAGNOSTICS_EVENT', payload: { ...payload, counters: { renderDraft: -1 } } },
      sessionId,
      ['DIAGNOSTICS_EVENT'],
    )).toBe(false);
  });

  it('accepts fixed-region body strokes for complex HTML fallback', () => {
    const sessionId = createSession();
    const message = {
      v: 1,
      sessionId,
      type: 'STROKE_COMMIT',
      payload: {
        stroke: {
          id: 'region-stroke',
          documentId: 'doc',
          revisionId: 'rev',
          surface: 'body',
          tool: 'pen',
          color: '#112233',
          size: 3,
          opacity: 1,
          coordinateSpace: 'body-region-fixed-v1',
          points: [{ x: 0.2, y: 100, pressure: 0.5 }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    };
    expect(isProtocolMessage(message, sessionId, ['STROKE_COMMIT'])).toBe(true);
  });

  it('accepts anchor-relative body strokes and atomic stroke batches', () => {
    const sessionId = createSession();
    const stroke = {
      id: 'anchored-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 100, pressure: 0.5, anchor: 'p1', anchorX: 0.25, anchorOffsetY: 0.5 }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'STROKE_COMMIT', payload: { stroke } },
      sessionId,
      ['STROKE_COMMIT'],
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'STROKES_COMMIT', payload: { strokes: [stroke] } },
      sessionId,
      ['STROKES_COMMIT'] as never,
    )).toBe(true);
    expect(isProtocolMessage(
      {
        v: 1,
        sessionId,
        type: 'STROKES_COMMIT',
        payload: { strokes: [stroke], historyRollback: { commandId: 4, stack: 'undo', historyInstanceId: 'history-2' } },
      },
      sessionId,
      ['STROKES_COMMIT'] as never,
    )).toBe(true);
    expect(isProtocolMessage(
      {
        v: 1,
        sessionId,
        type: 'STROKES_COMMIT',
        payload: { strokes: [stroke], historyRollback: { commandId: 0, stack: 'undo', historyInstanceId: 'history-2' } },
      },
      sessionId,
      ['STROKES_COMMIT'] as never,
    )).toBe(false);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'STROKES_DELETE', payload: { ids: ['anchored-stroke'] } },
      sessionId,
      ['STROKES_DELETE'] as never,
    )).toBe(true);
    expect(isProtocolMessage(
      { v: 1, sessionId, type: 'STROKES_DELETE', payload: { ids: [] } },
      sessionId,
      ['STROKES_DELETE'] as never,
    )).toBe(false);
    expect(isProtocolMessage(
      {
        v: 1,
        sessionId,
        type: 'SYNC_STROKES',
        payload: { strokes: [stroke], affectedIds: ['anchored-stroke'] },
      },
      sessionId,
      ['SYNC_STROKES'] as never,
    )).toBe(true);
    expect(isProtocolMessage(
      {
        v: 1,
        sessionId,
        type: 'HISTORY_COMMITTED',
        payload: { commandId: 4, historyInstanceId: 'history-2' },
      },
      sessionId,
      ['HISTORY_COMMITTED'] as never,
    )).toBe(true);
  });

  it('rejects strokes whose coordinate space does not match their surface', () => {
    const now = new Date().toISOString();
    const body = {
      id: 'body',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-fixed-width-v1',
      points: [{ x: 0.2, y: 10, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    };

    expect(isStroke({ ...body, coordinateSpace: 'note-fixed-canvas-v1' })).toBe(false);
    expect(isStroke({
      ...body,
      surface: 'note',
      notePageId: 'page',
      coordinateSpace: 'body-fixed-width-v1',
    })).toBe(false);
    expect(isStroke({ ...body, surface: 'note', notePageId: '' })).toBe(false);
  });
});
