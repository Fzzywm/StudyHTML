(function () {
  'use strict';

  var bootstrap;
  var bootstrapElement = document.getElementById('studyhtml-bootstrap');
  try {
    bootstrap = JSON.parse(bootstrapElement.textContent);
  } catch (error) {
    return;
  }
  if (bootstrapElement && bootstrapElement.parentNode) bootstrapElement.parentNode.removeChild(bootstrapElement);

  var sessionId = bootstrap.sessionId;
  var documentId = bootstrap.documentId;
  var revisionId = bootstrap.revisionId;
  var runtimeVersion = '0.7.0-alpha-runtime-1';
  window.parent.postMessage({
    v: 1,
    type: 'STUDYHTML_HELLO',
    sessionId: sessionId,
    nonce: bootstrap.nonce,
  }, bootstrap.parentOrigin || '*');
  window.addEventListener('pagehide', function (event) {
    if (event.persisted !== false) return;
    window.parent.postMessage({
      v: 1,
      type: 'DOCUMENT_UNLOAD',
      sessionId: sessionId,
      nonce: bootstrap.nonce,
    }, bootstrap.parentOrigin || '*');
  });
  var handwriting = globalThis.StudyHTMLHandwriting;
  var port = null;
  var ready = false;
  var renderFrame = 0;
  var draftFrame = 0;
  var progressTimer = 0;
  var activeDraw = null;
  var activeErase = null;
  var updateLocked = false;
  var overlay = null;
  var overlayWidth = 0;
  var overlayHeight = 0;
  var draftGroup = null;
  var resizeObserver = null;
  var inputLayer = null;
  var eraserCursor = null;
  var legacyLayers = [];
  var legacyLayersInitialized = false;
  var outline = [];
  var outlineOffsets = null;
  var outlineOffsetHeight = 0;
  var content = null;
  var diagnosticsEnabled = false;
  var diagnosticsInterval = 0;
  var diagnosticsScrollTimer = 0;
  var diagnosticsLayoutTimer = 0;
  var diagnosticsScrollActive = false;
  var diagnosticsCounters = {};
  var diagnosticsTimings = {};
  var diagnosticsPointers = {};
  var diagnosticsLastPointerAt = {};
  var settings = Object.assign(
    {
      mode: 'read',
      tool: 'pen',
      color: '#b03a2e',
      size: 3,
      eraserSize: 32,
      touchDraw: false,
      bodyLogicalWidth: 980,
    },
    bootstrap.settings || {},
  );
  var routingValue = bootstrap.adapterPlan && bootstrap.adapterPlan.routing;
  var routingDeclared = routingValue !== undefined;
  var routing = normalizeRouting(routingValue);
  var routeItemsByRouteId = new Map();
  if (routing) {
    routing.items.forEach(function (item) {
      routeItemsByRouteId.set(item.routeId, item);
    });
  }
  var routeAdapter = null;
  var routeAdapterRegistered = false;
  var routerReadyPending = false;
  var routeRoot = null;
  var activeRouteId = null;
  var activeRouteTargetId = null;
  var routeEpoch = 0;
  var routeReady = false;
  var routeWritingReady = false;
  var routeProgressSuppressed = true;
  var currentRouteRequest = null;
  var pendingInternalRequestId = null;
  var internalRouteSequence = 0;

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function isFinite(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function isRouteId(value) {
    return typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(value);
  }

  function normalizeRouting(value) {
    if (!isRecord(value) || value.version !== 1) return null;
    if (!isRouteId(value.initialRouteId)) return null;
    if (typeof value.rootSelector !== 'string' || !value.rootSelector.trim() || value.rootSelector.trim().length > 200) return null;
    if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > 500) return null;
    var ids = new Set();
    var routeIds = new Set();
    var items = [];
    for (var index = 0; index < value.items.length; index += 1) {
      var item = value.items[index];
      if (!isRecord(item) || !isRouteId(item.id) || !isRouteId(item.routeId)) return null;
      if (ids.has(item.id) || routeIds.has(item.routeId)) return null;
      if (typeof item.text !== 'string' || !item.text.trim()) return null;
      if (!Number.isInteger(item.level) || item.level < 1 || item.level > 6) return null;
      if (item.targetId !== undefined && !isRouteId(item.targetId)) return null;
      ids.add(item.id);
      routeIds.add(item.routeId);
      items.push({
        id: item.id,
        routeId: item.routeId,
        targetId: item.targetId,
        text: item.text,
        level: item.level,
      });
    }
    if (!routeIds.has(value.initialRouteId)) return null;
    return {
      version: 1,
      initialRouteId: value.initialRouteId,
      rootSelector: value.rootSelector,
      items: items,
    };
  }

  function routingMetadata() {
    return {
      version: routing.version,
      initialRouteId: routing.initialRouteId,
      rootSelector: routing.rootSelector,
      items: routing.items.map(function (item) {
        return {
          id: item.id,
          routeId: item.routeId,
          targetId: item.targetId,
          text: item.text,
          level: item.level,
        };
      }),
    };
  }

  function isHistoryRollback(value) {
    return isRecord(value) && Number.isInteger(value.commandId) && value.commandId > 0 &&
      typeof value.historyInstanceId === 'string' && value.historyInstanceId.length > 0 &&
      (value.stack === null || value.stack === 'undo' || value.stack === 'redo');
  }

  function isStroke(value) {
    return (
      isRecord(value) &&
      typeof value.id === 'string' &&
      value.id.length > 0 &&
      value.documentId === documentId &&
      value.revisionId === revisionId &&
      value.surface === 'body' &&
      !value.notePageId &&
      (value.routeId === undefined || isRouteId(value.routeId)) &&
      (value.tool === 'pen' || value.tool === 'highlighter') &&
      /^#[0-9a-f]{6}$/i.test(value.color) &&
      isFinite(value.size) &&
      Array.isArray(value.points) &&
      value.points.length > 0 &&
      value.points.every(function (point) {
        return isRecord(point) && isFinite(point.x) && isFinite(point.y) && isFinite(point.pressure);
      }) &&
      [
        'body-fixed-width-v1',
        'body-anchor-relative-v2',
        'body-region-fixed-v1',
        'legacy-anchor-normalized-v1',
      ].indexOf(value.coordinateSpace) >= 0
    );
  }

  function validMessage(message) {
    if (!isRecord(message) || message.v !== 1 || message.sessionId !== sessionId) return false;
    var payload = message.payload;
    switch (message.type) {
      case 'SET_MODE':
        return isRecord(payload) && ['read', 'write', 'smart'].indexOf(payload.mode) >= 0;
      case 'SET_TOOL':
        return isRecord(payload) && ['pen', 'highlighter', 'eraser'].indexOf(payload.tool) >= 0;
      case 'SET_COLOR':
        return isRecord(payload) && /^#[0-9a-f]{6}$/i.test(payload.color);
      case 'SET_SIZE':
        return isRecord(payload) && isFinite(payload.size) && payload.size > 0 && payload.size <= 24;
      case 'SET_ERASER_SIZE':
        return isRecord(payload) && isFinite(payload.size) && payload.size >= 8 && payload.size <= 80;
      case 'SET_TOUCH_DRAW':
        return isRecord(payload) && typeof payload.enabled === 'boolean';
      case 'SET_DIAGNOSTICS':
        return isRecord(payload) && typeof payload.enabled === 'boolean';
      case 'LOAD_STROKES':
        return isRecord(payload) && Array.isArray(payload.strokes) && payload.strokes.every(isStroke);
      case 'SYNC_STROKES':
        return isRecord(payload) && Array.isArray(payload.strokes) && payload.strokes.every(isStroke) &&
          Array.isArray(payload.affectedIds) && payload.affectedIds.every(function (id) {
            return typeof id === 'string' && id.length > 0;
          }) && (payload.historyRollback === undefined || isHistoryRollback(payload.historyRollback));
      case 'STROKE_COMMIT':
        return isRecord(payload) && isStroke(payload.stroke);
      case 'STROKES_COMMIT':
        return isRecord(payload) && Array.isArray(payload.strokes) && payload.strokes.length > 0 && payload.strokes.every(isStroke);
      case 'STROKE_DELETE':
      case 'STROKE_SAVED':
        return isRecord(payload) && typeof payload.id === 'string';
      case 'STROKES_DELETE':
        return isRecord(payload) && Array.isArray(payload.ids) && payload.ids.length > 0 && payload.ids.every(function (id) {
          return typeof id === 'string' && id.length > 0;
        });
      case 'HISTORY_COMMITTED':
        return isRecord(payload) && Number.isInteger(payload.commandId) && payload.commandId > 0 &&
          typeof payload.historyInstanceId === 'string' && payload.historyInstanceId.length > 0;
      case 'NAVIGATE':
        return isRecord(payload) && typeof payload.id === 'string';
      case 'ROUTE_NAVIGATE':
        return isRecord(payload) &&
          Object.keys(payload).every(function (key) {
            return ['requestId', 'epoch', 'routeId', 'anchorId', 'targetId', 'source'].indexOf(key) >= 0;
          }) &&
          typeof payload.requestId === 'string' && payload.requestId.length > 0 && payload.requestId.length <= 128 &&
          Number.isInteger(payload.epoch) && payload.epoch > 0 &&
          isRouteId(payload.routeId) && isRouteId(payload.anchorId) &&
          (payload.targetId === undefined || isRouteId(payload.targetId)) &&
          (payload.source === 'parent' || payload.source === 'textbook');
      case 'RESTORE_PROGRESS':
        return isRecord(payload) && isFinite(payload.scrollY) && payload.scrollY >= 0 && isFinite(payload.ratio);
      case 'REQUEST_PROGRESS':
      case 'CANCEL_ACTIVE_INPUT':
      case 'PREPARE_UPDATE':
      case 'CANCEL_UPDATE_PREPARATION':
        return payload === undefined;
      case 'CONFIRM_DOCUMENT':
        return isRecord(payload) && Object.keys(payload).length === 1 &&
          typeof payload.challenge === 'string' && /^[a-z0-9-]{12,64}$/i.test(payload.challenge);
      case 'UNDO':
      case 'REDO':
        return payload === undefined || isRecord(payload);
      case 'CLEAR':
        return isRecord(payload) &&
          Object.keys(payload).every(function (key) { return key === 'persisted' || key === 'strokeIds' || key === 'routeId'; }) &&
          payload.persisted === true &&
          Array.isArray(payload.strokeIds) && payload.strokeIds.length <= 5000 &&
          payload.strokeIds.every(function (id) { return typeof id === 'string' && id.length > 0; }) &&
          (routing ? payload.routeId === activeRouteId : payload.routeId === undefined);
      default:
        return false;
    }
  }

  function post(type, payload) {
    if (!port) return;
    port.postMessage({ v: 1, sessionId: sessionId, type: type, payload: payload });
  }

  function diagnosticNow() {
    return performance.timeOrigin + performance.now();
  }

  function diagnosticCount(name) {
    if (!diagnosticsEnabled) return;
    diagnosticsCounters[name] = (diagnosticsCounters[name] || 0) + 1;
  }

  function diagnosticTime(name, startedAt) {
    if (!diagnosticsEnabled) return;
    var duration = performance.now() - startedAt;
    var current = diagnosticsTimings[name] || { count: 0, totalMs: 0, maxMs: 0 };
    current.count += 1;
    current.totalMs += duration;
    current.maxMs = Math.max(current.maxMs, duration);
    diagnosticsTimings[name] = current;
  }

  function diagnosticMeasure(name, operation) {
    if (!diagnosticsEnabled) return operation();
    var startedAt = performance.now();
    diagnosticCount(name);
    try {
      return operation();
    } finally {
      diagnosticTime(name, startedAt);
    }
  }

  function diagnosticEvent(name) {
    if (!diagnosticsEnabled) return;
    post('DIAGNOSTICS_EVENT', {
      at: diagnosticNow(),
      runtimeVersion: runtimeVersion,
      event: name,
      counters: diagnosticsCounters,
      timings: diagnosticsTimings,
    });
  }

  function diagnosticPointer(event) {
    if (!diagnosticsEnabled) return;
    var type = event.pointerType || 'unknown';
    if (['pen', 'touch', 'mouse'].indexOf(type) < 0) return;
    var now = performance.now();
    var coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents().length : 0;
    var current = diagnosticsPointers[type] || {
      count: 0,
      minPressure: 1,
      maxPressure: 0,
      maxIntervalMs: 0,
      coalescedEvents: 0,
    };
    var pressure = typeof event.pressure === 'number' && isFinite(event.pressure) ? event.pressure : 0;
    current.count += 1;
    current.minPressure = Math.min(current.minPressure, pressure);
    current.maxPressure = Math.max(current.maxPressure, pressure);
    if (diagnosticsLastPointerAt[type] !== undefined) {
      current.maxIntervalMs = Math.max(current.maxIntervalMs, now - diagnosticsLastPointerAt[type]);
    }
    current.coalescedEvents += coalesced;
    diagnosticsLastPointerAt[type] = now;
    diagnosticsPointers[type] = current;
  }

  function diagnosticLayout() {
    var bodyRect = document.body.getBoundingClientRect();
    var contentRect = content.getBoundingClientRect();
    var overlayRect = overlay ? overlay.getBoundingClientRect() : null;
    var lastContentTop = contentRect.top;
    var lastContentBottom = contentRect.bottom;
    var children = content.children;
    for (var index = children.length - 1; index >= 0; index -= 1) {
      var child = children[index];
      if (
        child.tagName === 'SCRIPT' ||
        child.tagName === 'STYLE' ||
        child.classList.contains('studyhtml-stroke-layer') ||
        child.classList.contains('studyhtml-input-layer') ||
        child.classList.contains('studyhtml-eraser-cursor')
      ) continue;
      var childRect = child.getBoundingClientRect();
      lastContentTop = childRect.top;
      lastContentBottom = childRect.bottom;
      break;
    }
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      documentClientHeight: document.documentElement.clientHeight,
      documentClientWidth: document.documentElement.clientWidth,
      documentScrollHeight: document.documentElement.scrollHeight,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyWidth: bodyRect.width,
      bodyHeight: bodyRect.height,
      bodyScrollWidth: document.body.scrollWidth,
      bodyScrollHeight: document.body.scrollHeight,
      contentWidth: contentRect.width,
      contentHeight: contentRect.height,
      contentScrollWidth: content.scrollWidth,
      contentScrollHeight: content.scrollHeight,
      overlayWidth: overlayRect ? overlayRect.width : 0,
      overlayHeight: overlayRect ? overlayRect.height : 0,
      overlayScrollWidth: overlay ? overlay.scrollWidth : 0,
      overlayScrollHeight: overlay ? overlay.scrollHeight : 0,
      lastContentOffsetTop: Math.max(0, lastContentTop - contentRect.top),
      lastContentBottom: Math.max(0, lastContentBottom),
      lastContentOffsetBottom: Math.max(0, lastContentBottom - contentRect.top),
    };
  }

  function diagnosticSnapshot() {
    if (!diagnosticsEnabled || !content) return;
    post('DIAGNOSTICS_EVENT', {
      at: diagnosticNow(),
      runtimeVersion: runtimeVersion,
      counters: diagnosticsCounters,
      timings: diagnosticsTimings,
      layout: diagnosticLayout(),
      nodes: {
        body: document.getElementsByTagName('*').length,
        annotation: overlay ? overlay.querySelectorAll('[data-stroke-id]').length : 0,
        legacyLayers: legacyLayers.length,
      },
      pointers: diagnosticsPointers,
    });
  }

  function scheduleLayoutSettled() {
    if (!diagnosticsEnabled) return;
    if (diagnosticsLayoutTimer) clearTimeout(diagnosticsLayoutTimer);
    diagnosticsLayoutTimer = setTimeout(function () {
      diagnosticsLayoutTimer = 0;
      diagnosticEvent('layout-settled');
      diagnosticSnapshot();
    }, 500);
  }

  function setDiagnosticsEnabled(enabled) {
    diagnosticsEnabled = enabled;
    if (diagnosticsInterval) {
      clearInterval(diagnosticsInterval);
      diagnosticsInterval = 0;
    }
    if (diagnosticsScrollTimer) {
      clearTimeout(diagnosticsScrollTimer);
      diagnosticsScrollTimer = 0;
    }
    diagnosticsScrollActive = false;
    if (!enabled) return;
    diagnosticsCounters = {};
    diagnosticsTimings = {};
    diagnosticsPointers = {};
    diagnosticsLastPointerAt = {};
    if (ready) diagnosticEvent('runtime-ready');
    diagnosticSnapshot();
    diagnosticsInterval = setInterval(diagnosticSnapshot, 1000);
  }

  function whenReady() {
    if (document.readyState !== 'loading') return Promise.resolve();
    return new Promise(function (resolve) {
      document.addEventListener('DOMContentLoaded', resolve, { once: true });
    });
  }

  function collectOutline() {
    if (Array.isArray(bootstrap.outline)) return bootstrap.outline;
    var selector =
      bootstrap.adapter === 'standard'
        ? '[data-study-chapter], [data-study-block]'
        : bootstrap.adapter === 'legacy'
          ? 'h1, h2.ch, .kp[id]'
          : 'h1, h2, h3';
    return Array.prototype.slice.call(document.querySelectorAll(selector)).slice(0, 500).map(function (element, index) {
      if (!element.id) element.id = 'studyhtml-heading-' + (index + 1);
      var knowledgePoint = bootstrap.adapter === 'legacy' && element.matches('.kp[id]');
      var textSource = knowledgePoint
        ? element.querySelector('.kpt') || element.querySelector('.kp-h') || element
        : element;
      return {
        id: element.id,
        text: (textSource.textContent || '').replace(/\s+/g, ' ').trim(),
        level: knowledgePoint ? 3 : Number(element.tagName.slice(1)) || 2,
      };
    });
  }

  function assignLegacyAnchors() {
    var selector = 'p,li,table,.formula,.demo,figure,.box,h3,h4';
    Array.prototype.forEach.call(document.querySelectorAll('.kp[id] > .kp-b'), function (body) {
      Array.prototype.forEach.call(body.querySelectorAll(selector), function (element, index) {
        element.setAttribute('data-ann-anchor', 'a' + index);
      });
    });
  }

  function createSvg(className) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.pointerEvents = 'none';
    return svg;
  }

  function createOverlay() {
    if (overlay) {
      if (overlay.parentNode !== content) content.appendChild(overlay);
      return;
    }
    if (getComputedStyle(content).position === 'static') content.style.position = 'relative';
    overlay = createSvg('studyhtml-stroke-layer');
    overlay.style.position = 'absolute';
    overlay.style.left = '0';
    overlay.style.top = '0';
    overlay.style.zIndex = '2147483647';
    overlay.style.overflow = 'visible';
    content.appendChild(overlay);
    overlayWidth = 0;
    overlayHeight = 0;
    updateOverlayViewBox();
  }

  function createInputLayer() {
    if (inputLayer) return;
    inputLayer = document.createElement('div');
    inputLayer.className = 'studyhtml-input-layer';
    inputLayer.setAttribute('aria-hidden', 'true');
    inputLayer.style.position = 'fixed';
    inputLayer.style.inset = '0';
    inputLayer.style.zIndex = '2147483646';
    inputLayer.style.background = 'transparent';
    inputLayer.style.pointerEvents = 'none';
    inputLayer.style.touchAction = 'none';
    document.body.appendChild(inputLayer);
  }

  function createEraserCursor() {
    eraserCursor = document.createElement('div');
    eraserCursor.className = 'studyhtml-eraser-cursor';
    eraserCursor.setAttribute('aria-hidden', 'true');
    eraserCursor.style.position = 'fixed';
    eraserCursor.style.left = '0';
    eraserCursor.style.top = '0';
    eraserCursor.style.border = '1px solid rgba(26, 77, 143, 0.9)';
    eraserCursor.style.borderRadius = '50%';
    eraserCursor.style.background = 'rgba(26, 77, 143, 0.08)';
    eraserCursor.style.boxShadow = 'inset 0 0 0 1px rgba(255, 255, 255, 0.9)';
    eraserCursor.style.transform = 'translate(-50%, -50%)';
    eraserCursor.style.pointerEvents = 'none';
    eraserCursor.style.zIndex = '2147483647';
    eraserCursor.style.display = 'none';
    document.documentElement.appendChild(eraserCursor);
  }

  function hideEraserCursor() {
    if (eraserCursor) eraserCursor.style.display = 'none';
  }

  function updateEraserCursor(event) {
    if (!eraserCursor || settings.mode === 'read' || settings.tool !== 'eraser') {
      hideEraserCursor();
      return;
    }
    eraserCursor.style.display = 'block';
    eraserCursor.style.left = event.clientX + 'px';
    eraserCursor.style.top = event.clientY + 'px';
    eraserCursor.style.width = settings.eraserSize + 'px';
    eraserCursor.style.height = settings.eraserSize + 'px';
  }

  function applyInteractionMode() {
    var routedWritingBlocked = Boolean(routing && (!bootstrap.interactive || !routeReady || !routeWritingReady));
    var writing = settings.mode === 'write' && !routedWritingBlocked;
    var touchAction = writing ? 'none' : settings.mode === 'smart' ? 'pan-y' : 'auto';
    document.documentElement.style.setProperty('touch-action', touchAction, 'important');
    document.body.style.setProperty('touch-action', touchAction, 'important');
    document.body.style.setProperty('user-select', writing ? 'none' : '', 'important');
    document.body.style.setProperty('-webkit-user-select', writing ? 'none' : '', 'important');
    if (settings.mode !== 'read') {
      createOverlay();
      createInputLayer();
    }
    if (inputLayer) inputLayer.style.pointerEvents = writing ? 'auto' : 'none';
    if (!writing) hideEraserCursor();
  }

  function updateOverlayViewBox() {
    if (!overlay || !content) return;
    diagnosticCount('scroll-height-read');
    var previousDisplay = overlay.style.display;
    if (previousDisplay !== 'none') overlay.style.display = 'none';
    var width = Math.max(1, content.clientWidth);
    var height = Math.max(1, content.scrollHeight);
    if (previousDisplay !== 'none') overlay.style.display = previousDisplay;
    if (width === overlayWidth && height === overlayHeight) return;
    diagnosticCount('overlay-view-box-update');
    overlayWidth = width;
    overlayHeight = height;
    overlay.style.width = width + 'px';
    overlay.style.height = height + 'px';
    overlay.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  }

  function observeContentSize() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (typeof ResizeObserver !== 'function') return;
    if (!content) return;
    resizeObserver = new ResizeObserver(function () {
      diagnosticCount('resize');
      if (outlineOffsets && document.documentElement.scrollHeight !== outlineOffsetHeight) {
        outlineOffsets = null;
      }
      scheduleRender();
      scheduleLayoutSettled();
    });
    resizeObserver.observe(content);
  }

  function createLegacyLayers() {
    legacyLayersInitialized = true;
    legacyLayers = [];
    Array.prototype.forEach.call(document.querySelectorAll('.kp[id] > .kp-b'), function (body) {
      if (getComputedStyle(body).position === 'static') body.style.position = 'relative';
      var svg = createSvg('studyhtml-legacy-layer');
      svg.style.position = 'absolute';
      svg.style.left = '0';
      svg.style.top = '0';
      svg.style.width = '100%';
      svg.style.height = '100%';
      svg.style.zIndex = '12';
      svg.style.overflow = 'visible';
      body.appendChild(svg);
      legacyLayers.push({ kpId: body.parentNode.id, body: body, svg: svg });
    });
  }

  function ensureLegacyLayers() {
    if (legacyLayersInitialized) return;
    if (!strokes.some(function (stroke) { return stroke.coordinateSpace === 'legacy-anchor-normalized-v1'; })) return;
    createLegacyLayers();
  }

  function getContentRect() {
    var rootSelector = bootstrap.adapterPlan && bootstrap.adapterPlan.rootSelector;
    if (!content) content = document.querySelector(rootSelector || 'main .page, main, article, [data-study-root], body');
    return content.getBoundingClientRect();
  }

  function containsCollapsible(element) {
    return Boolean(element && element.querySelector('[data-studyhtml-collapsible]'));
  }

  function findAnchor(target, clientX, clientY) {
    var plan = bootstrap.adapterPlan;
    if (plan && plan.annotationMode === 'region') return { id: '', rect: null };
    var element = target instanceof Element && target !== inputLayer ? target : null;
    if (!element || !content.contains(element)) {
      var candidates = typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(clientX, clientY)
        : [document.elementFromPoint(clientX, clientY)];
      element = candidates.find(function (candidate) {
        return candidate && candidate !== inputLayer && content.contains(candidate);
      }) || null;
    }
    var anchorSelector = plan && plan.anchorSelector
      ? plan.anchorSelector
      : '[data-study-block], .kp-b, section, article, p, li, table, .demo, figure';
    var anchor = element && element.closest(anchorSelector);
    if (!anchor && element) {
      while (element && element !== content) {
        if (element.matches('div')) {
          anchor = element;
          break;
        }
        element = element.parentElement;
      }
    }
    var collapsible = element && element.closest('[data-studyhtml-collapsible]');
    if (collapsible && content.contains(collapsible) && (!anchor || anchor.contains(collapsible))) {
      anchor = collapsible;
    } else if (anchor && containsCollapsible(anchor)) {
      var candidate = element;
      while (candidate && candidate !== anchor) {
        if (candidate.matches('div') && !containsCollapsible(candidate)) {
          anchor = candidate;
          break;
        }
        candidate = candidate.parentElement;
      }
    }
    if (!anchor || !content.contains(anchor) || (routing && anchor === content)) return { id: '', rect: null };
    if (routing && !isRouteId(anchor.id)) return { id: '', rect: null };
    if (!anchor.id) anchor.id = createRuntimeAnchorId(anchor);
    anchor.setAttribute('data-studyhtml-anchor', anchor.id);
    return { id: anchor.id, rect: anchor.getBoundingClientRect() };
  }

  function getLayout(anchorId) {
    var contentRect = getContentRect();
    var anchor = anchorId ? document.getElementById(anchorId) : null;
    return {
      contentRect: contentRect,
      logicalWidth: settings.bodyLogicalWidth,
      anchorId: anchorId || '',
      anchorRect: anchor ? anchor.getBoundingClientRect() : null,
    };
  }

  function markCollapsibleAnchors() {
    var panels = new Set();
    Array.prototype.forEach.call(document.querySelectorAll('[aria-controls]'), function (control) {
      var id = control.getAttribute('aria-controls');
      var panel = id && document.getElementById(id);
      if (panel) panels.add(panel);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[hidden][id], details[id]'), function (panel) {
      panels.add(panel);
    });
    panels.forEach(function (panel) {
      if (content.contains(panel)) panel.setAttribute('data-studyhtml-collapsible', '');
    });
  }

  function createRuntimeAnchorId(element) {
    var tag = element.tagName.toLowerCase();
    var candidates = content.querySelectorAll(tag);
    var index = Array.prototype.indexOf.call(candidates, element) + 1;
    var id = 'studyhtml-runtime-' + tag + '-' + index;
    while (document.getElementById(id)) id += '-';
    return id;
  }

  function restoreRuntimeAnchorIds(ids) {
    if (!Array.isArray(ids) || !ids.length) return;
    var remaining = new Set(ids);
    remaining.forEach(function (id) {
      if (document.getElementById(id)) return;
      var legacyDiv = /^studyhtml-runtime-anchor-(\d+)(-*)$/.exec(id);
      var tagged = /^studyhtml-runtime-(.+)-(\d+)(-*)$/.exec(id);
      var element = null;
      if (legacyDiv) {
        element = content.querySelectorAll('div')[Number(legacyDiv[1]) - 1];
      } else if (tagged) {
        element = content.querySelectorAll(tagged[1])[Number(tagged[2]) - 1];
      }
      if (element && !element.id) element.id = id;
    });

    var sequential = [...remaining]
      .map(function (id) { return /^studyhtml-anchor-(\d+)$/.exec(id); })
      .filter(Boolean)
      .map(function (match) { return Number(match[1]); })
      .sort(function (left, right) { return left - right; });
    if (!sequential.length) return;
    var plan = bootstrap.adapterPlan;
    var selector = plan && plan.anchorSelector
      ? plan.anchorSelector
      : '[data-study-block], .kp-b, section, article, p, li, table, .demo, figure';
    var candidates = content.querySelectorAll(selector);
    var counter = 0;
    Array.prototype.forEach.call(candidates, function (element) {
      if (element.id) return;
      counter += 1;
      if (sequential.indexOf(counter) >= 0) element.id = 'studyhtml-anchor-' + counter;
    });
  }

  function isAnchorVisible(anchorId) {
    if (!anchorId) return true;
    var anchor = document.getElementById(anchorId);
    if (!anchor) return !routing;
    return anchor.getClientRects().length > 0 && window.getComputedStyle(anchor).visibility !== 'hidden';
  }

  function isStrokePositionCollapsed(stroke, layout) {
    if (!layout.anchorId || !layout.anchorRect) return false;
    var anchor = document.getElementById(layout.anchorId);
    if (!anchor) return false;
    if (typeof layout.hasHiddenCollapsible !== 'boolean') {
      var panels = anchor.querySelectorAll('[data-studyhtml-collapsible]');
      layout.hasHiddenCollapsible = Array.prototype.some.call(panels, function (panel) {
        return panel.getClientRects().length === 0;
      });
    }
    if (!layout.hasHiddenCollapsible) return false;
    return stroke.points.some(function (point) {
      return isFinite(point.anchorY) && point.anchorY > layout.anchorRect.height + 1;
    });
  }

  function capturePoint(clientX, clientY, pressure, layout) {
    var capture = layout.anchorId && layout.anchorRect
      ? handwriting.captureAnchoredBodyPoint
      : handwriting.captureBodyPoint;
    return capture(clientX, clientY, layout, pressure);
  }

  function layoutHasCollapsibleContent(layout) {
    if (typeof layout.hasCollapsibleContent !== 'boolean') {
      var anchor = layout.anchorId ? document.getElementById(layout.anchorId) : null;
      layout.hasCollapsibleContent = containsCollapsible(anchor);
    }
    return layout.hasCollapsibleContent;
  }

  function mapPoint(point, layout) {
    var preserveAnchorY = layoutHasCollapsibleContent(layout) &&
      layout.anchorRect &&
      point.anchor === layout.anchorId &&
      isFinite(point.anchorX) &&
      isFinite(point.anchorY);
    var client = preserveAnchorY
      ? {
        x: layout.anchorRect.left + point.anchorX * layout.anchorRect.width,
        y: layout.anchorRect.top + point.anchorY,
      }
      : handwriting.mapAnchoredBodyPoint(point, layout);
    return {
      x: client.x - layout.contentRect.left - content.clientLeft,
      y: client.y - layout.contentRect.top - content.clientTop,
    };
  }

  function pressureOrFallback(value) {
    return handwriting.pressureOrFallback(value);
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'stroke-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  var strokes = [];
  var history = new handwriting.StrokeHistory();

  function postRouteError(details, message) {
    var payload = { message: message };
    if (details) {
      if (details.requestId !== undefined) payload.requestId = details.requestId;
      if (details.epoch !== undefined) payload.epoch = details.epoch;
      if (details.routeId !== undefined) payload.routeId = details.routeId;
    }
    post('ROUTE_ERROR', payload);
  }

  function flushRouterReady() {
    if (!routerReadyPending || !ready || !port) return;
    routerReadyPending = false;
    post('ROUTER_READY', { version: 1 });
  }

  function announceRouterReady() {
    routerReadyPending = true;
    flushRouterReady();
  }

  function resetRouteHistory() {
    history = new handwriting.StrokeHistory();
    syncStrokes();
    if (overlay && overlay.childNodes.length) overlay.textContent = '';
    draftGroup = null;
    renderAll();
    historyState();
  }

  function clearRouteRequestTimeout(request) {
    if (!request || !request.timeout) return;
    clearTimeout(request.timeout);
    request.timeout = 0;
  }

  function failCurrentRoute(message) {
    var request = currentRouteRequest;
    if (!request) return;
    clearRouteRequestTimeout(request);
    currentRouteRequest = null;
    if (!request.controller.signal.aborted) request.controller.abort();
    routeReady = false;
    routeWritingReady = false;
    routeProgressSuppressed = true;
    activeRouteId = null;
    activeRouteTargetId = null;
    resetRouteHistory();
    applyInteractionMode();
    postRouteError(request.payload, message);
  }

  function validateRouteRequest(payload) {
    var item = routeItemsByRouteId.get(payload.routeId);
    if (!item) return '未知的动态路由。';
    if (payload.anchorId !== item.id) return '动态路由的学习单元标识不匹配。';
    if (item.targetId) {
      if (payload.targetId !== item.targetId) return '动态路由的目标锚点不匹配。';
    } else if (payload.targetId !== undefined) {
      return '动态路由未声明目标锚点。';
    }
    return null;
  }

  function beginRouteNavigation(payload) {
    if (!routing || !bootstrap.interactive || !routeAdapterRegistered || !routeAdapter) {
      postRouteError(payload, '动态路由尚未注册或当前文档不允许路由导航。');
      return;
    }
    if (payload.source === 'textbook' && (!pendingInternalRequestId || pendingInternalRequestId !== payload.requestId)) return;
    var validationError = validateRouteRequest(payload);
    if (validationError) {
      postRouteError(payload, validationError);
      return;
    }
    if (payload.epoch <= routeEpoch) return;
    if (currentRouteRequest) {
      clearRouteRequestTimeout(currentRouteRequest);
      if (!currentRouteRequest.controller.signal.aborted) currentRouteRequest.controller.abort();
    }
    pendingInternalRequestId = null;
    routeEpoch = payload.epoch;
    routeReady = false;
    routeWritingReady = false;
    routeProgressSuppressed = true;
    activeRouteId = null;
    activeRouteTargetId = null;
    outlineOffsets = null;
    cancelActiveInput();
    resetRouteHistory();
    applyInteractionMode();
    var controller = new AbortController();
    var request = {
      payload: payload,
      controller: controller,
      timeout: 0,
    };
    currentRouteRequest = request;
    request.timeout = setTimeout(function () {
      if (currentRouteRequest === request) failCurrentRoute('路由未在超时时间内就绪。');
    }, 10000);
    try {
      var result = routeAdapter.navigate(payload.routeId, {
        signal: controller.signal,
        requestId: payload.requestId,
        anchorId: payload.anchorId,
        targetId: payload.targetId,
      });
      if (result && typeof result.then === 'function') {
        result.then(null, function () {
          if (currentRouteRequest === request) {
            failCurrentRoute('动态路由导航失败。');
          }
        });
      }
    } catch (error) {
      if (currentRouteRequest === request) {
        failCurrentRoute('动态路由导航失败。');
      }
    }
  }

  function reportRouteReady(routeId, requestId) {
    var request = currentRouteRequest;
    if (!request || request.payload.requestId !== requestId || request.payload.routeId !== routeId) return;
    if (!routing || !routeAdapter || !content) {
      failCurrentRoute('动态路由运行环境无效。');
      return;
    }
    var roots = document.querySelectorAll(routing.rootSelector);
    if (roots.length !== 1 || roots[0] !== content || content !== routeRoot) {
      failCurrentRoute('动态路由的稳定正文根容器无效。');
      return;
    }
    var actualRouteId = '';
    try {
      actualRouteId = routeAdapter.getCurrentRouteId();
    } catch (error) {
      failCurrentRoute('无法确认动态路由的当前章节。');
      return;
    }
    if (actualRouteId !== routeId) {
      failCurrentRoute('教材报告的路由与实际渲染路由不一致。');
      return;
    }
    if (request.payload.targetId) {
      var target = document.getElementById(request.payload.targetId);
      var targets = document.querySelectorAll('[id="' + request.payload.targetId + '"]');
      if (!target || !content.contains(target) || targets.length !== 1 || !isAnchorVisible(target.id) || isInteractiveAnnotationTarget(target)) {
        failCurrentRoute('动态路由的稳定正文锚点缺失或不可见。');
        return;
      }
    }
    clearRouteRequestTimeout(request);
    currentRouteRequest = null;
    activeRouteId = routeId;
    activeRouteTargetId = request.payload.targetId || null;
    routeReady = true;
    routeWritingReady = false;
    routeProgressSuppressed = true;
    if (overlay && overlay.parentNode !== content) content.appendChild(overlay);
    if (!overlay && settings.mode !== 'read') createOverlay();
    overlayWidth = 0;
    overlayHeight = 0;
    if (overlay) updateOverlayViewBox();
    markCollapsibleAnchors();
    observeContentSize();
    outlineOffsets = null;
    applyInteractionMode();
    scheduleRender();
    post('ROUTE_READY', {
      requestId: request.payload.requestId,
      epoch: request.payload.epoch,
      routeId: routeId,
      anchorId: request.payload.anchorId,
    });
  }

  function registerRouteAdapter(adapter) {
    if (!routing || !bootstrap.interactive) {
      postRouteError(null, '当前文档不提供动态路由接口。');
      return;
    }
    if (routeAdapterRegistered) {
      postRouteError(null, '动态路由适配器只能注册一次。');
      return;
    }
    if (!isRecord(adapter) || typeof adapter.navigate !== 'function' || typeof adapter.getCurrentRouteId !== 'function') {
      postRouteError(null, '动态路由适配器格式无效。');
      return;
    }
    routeAdapter = adapter;
    routeAdapterRegistered = true;
    announceRouterReady();
  }

  function requestInternalRouteNavigation(routeId, targetId) {
    if (!routing || !bootstrap.interactive || !routeAdapterRegistered) {
      postRouteError(null, '动态路由尚未注册或当前文档不允许路由导航。');
      return;
    }
    var item = routeItemsByRouteId.get(routeId);
    if (!item) {
      postRouteError({ routeId: routeId }, '未知的动态路由。');
      return;
    }
    var resolvedTargetId = targetId === undefined ? item.targetId : targetId;
    if (resolvedTargetId !== item.targetId) {
      postRouteError({ routeId: routeId }, '动态路由的目标锚点不匹配。');
      return;
    }
    var requestId = 'internal-' + (++internalRouteSequence);
    pendingInternalRequestId = requestId;
    post('ROUTE_CHANGE_REQUESTED', {
      requestId: requestId,
      routeId: routeId,
      anchorId: item.id,
      targetId: resolvedTargetId,
    });
  }

  function prepareRoutedStrokes(incoming) {
    if (!routing) return incoming;
    if (!routeReady || !activeRouteId) return [];
    return incoming.filter(function (stroke) {
      var first = stroke.points[0];
      var anchor = first && document.getElementById(first.anchor);
      return stroke.routeId === activeRouteId &&
        stroke.coordinateSpace === 'body-anchor-relative-v2' &&
        first && isRouteId(first.anchor) &&
        hasRoutedBodyAnchor(first.anchor) &&
        stroke.points.every(function (point) { return point.anchor === first.anchor; });
    });
  }

  function isInteractiveAnnotationTarget(element) {
    return Boolean(element && element.closest(
      'a, button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), ' +
      '[role="button"], [role="link"], [data-studyhtml-no-annotation]',
    ));
  }

  function hasRoutedBodyAnchor(anchorId) {
    if (!routing || !routeReady || !activeRouteTargetId) return false;
    var anchor = document.getElementById(anchorId);
    var target = document.getElementById(activeRouteTargetId);
    return Boolean(
      anchor && target && content.contains(target) && target.contains(anchor) &&
      !isInteractiveAnnotationTarget(anchor),
    );
  }

  function isRoutedBodyAnchor(anchorId) {
    return hasRoutedBodyAnchor(anchorId) && isAnchorVisible(anchorId);
  }

  function syncStrokes() {
    strokes = history.list();
  }

  function historyState() {
    post('HISTORY_CHANGED', { canUndo: history.canUndo, canRedo: history.canRedo });
  }

  function historyRollback(stack) {
    var command = history.lastCommand;
    if (!command) return undefined;
    history.retainCommand(command.id);
    return { commandId: command.id, stack: stack, historyInstanceId: history.instanceId };
  }

  function addStroke(stroke) {
    history.add(stroke);
    syncStrokes();
  }

  function applyHistory(direction) {
    var changes = direction === 'undo' ? history.undoChanges() : history.redoChanges();
    syncStrokes();
    return changes;
  }

  function styleNode(node, stroke) {
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', stroke.color);
    node.setAttribute('stroke-opacity', stroke.tool === 'highlighter' ? '0.35' : String(stroke.opacity));
    node.setAttribute('stroke-linecap', 'round');
    node.setAttribute('stroke-linejoin', 'round');
    if (stroke.tool === 'highlighter') node.style.mixBlendMode = 'multiply';
  }

  function createStrokeGroup(stroke, mapped) {
    var group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('data-stroke-id', stroke.id);
    var baseWidth = stroke.size * (stroke.tool === 'highlighter' ? 3 : 1);
    if (mapped.length === 1) {
      var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', mapped[0].x.toFixed(2));
      dot.setAttribute('cy', mapped[0].y.toFixed(2));
      dot.setAttribute('r', (baseWidth / 2).toFixed(2));
      dot.setAttribute('fill', stroke.color);
      dot.setAttribute('fill-opacity', stroke.tool === 'highlighter' ? '0.35' : String(stroke.opacity));
      group.appendChild(dot);
      return group;
    }
    var runs = [];
    var current = null;
    for (var index = 1; index < mapped.length; index += 1) {
      var pressure = (stroke.points[index - 1].pressure + stroke.points[index].pressure) / 2;
      var bucket = stroke.tool === 'highlighter' ? 0 : Math.max(0, Math.min(2, Math.floor(pressure * 3)));
      if (!current || current.bucket !== bucket) {
        current = {
          bucket: bucket,
          pressureSum: pressure,
          count: 1,
          d: 'M' + mapped[index - 1].x.toFixed(2) + ',' + mapped[index - 1].y.toFixed(2) +
            'L' + mapped[index].x.toFixed(2) + ',' + mapped[index].y.toFixed(2),
        };
        runs.push(current);
      } else {
        current.d += 'L' + mapped[index].x.toFixed(2) + ',' + mapped[index].y.toFixed(2);
        current.pressureSum += pressure;
        current.count += 1;
      }
    }
    runs.forEach(function (run) {
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      var average = run.pressureSum / Math.max(1, run.count);
      var factor = stroke.tool === 'highlighter' ? 1 : 0.55 + average * 0.9;
      path.setAttribute('d', run.d);
      path.setAttribute('stroke-width', (baseWidth * factor).toFixed(2));
      styleNode(path, stroke);
      group.appendChild(path);
    });
    return group;
  }

  function appendMappedStroke(target, stroke, layoutCache) {
    if (stroke.coordinateSpace === 'legacy-anchor-normalized-v1') return;
    var anchorId = stroke.points[0].anchor;
    if (!isAnchorVisible(anchorId)) return;
    var layout = layoutCache.get(anchorId);
    if (!layout) {
      layout = getLayout(anchorId);
      layoutCache.set(anchorId, layout);
    }
    if (isStrokePositionCollapsed(stroke, layout)) return;
    var mapped = stroke.points.map(function (point) {
      return mapPoint(point, layout);
    });
    target.appendChild(createStrokeGroup(stroke, mapped));
  }

  function renderBody() {
    var hasBodyStrokes = strokes.some(function (stroke) {
      return stroke.coordinateSpace !== 'legacy-anchor-normalized-v1';
    });
    if (!hasBodyStrokes && !activeDraw) {
      if (overlay) {
        if (overlay.childNodes.length) overlay.textContent = '';
        updateOverlayViewBox();
      }
      draftGroup = null;
      return;
    }
    if (!overlay) createOverlay();
    updateOverlayViewBox();
    overlay.textContent = '';
    draftGroup = null;
    var layoutCache = new Map();
    strokes.forEach(function (stroke) {
      appendMappedStroke(overlay, stroke, layoutCache);
    });
  }

  function renderDraftImpl() {
    if (!overlay) {
      if (!activeDraw) return;
      createOverlay();
    }
    if (draftGroup && draftGroup.parentNode) draftGroup.parentNode.removeChild(draftGroup);
    draftGroup = null;
    if (!activeDraw) return;
    var layout = activeDraw.layout;
    var mapped = activeDraw.stroke.points.map(function (point) {
      return mapPoint(point, layout);
    });
    draftGroup = createStrokeGroup(activeDraw.stroke, mapped);
    overlay.appendChild(draftGroup);
  }

  function renderDraft() {
    diagnosticMeasure('renderDraft', renderDraftImpl);
  }

  function renderLegacy() {
    if (!strokes.some(function (stroke) { return stroke.coordinateSpace === 'legacy-anchor-normalized-v1'; })) {
      if (legacyLayersInitialized) legacyLayers.forEach(function (layer) { layer.svg.textContent = ''; });
      return;
    }
    ensureLegacyLayers();
    legacyLayers.forEach(function (layer) {
      var rect = layer.body.getBoundingClientRect();
      layer.svg.setAttribute('viewBox', '0 0 ' + Math.max(1, rect.width) + ' ' + Math.max(1, rect.height));
      layer.svg.textContent = '';
      strokes.forEach(function (stroke) {
        if (
          stroke.coordinateSpace !== 'legacy-anchor-normalized-v1' ||
          stroke.legacyKpId !== layer.kpId ||
          stroke.unmatched
        ) return;
        var mapped = mapLegacyStroke(stroke, layer);
        layer.svg.appendChild(createStrokeGroup(stroke, mapped));
      });
    });
  }

  function mapLegacyStroke(stroke, layer) {
    var rect = layer.body.getBoundingClientRect();
    return stroke.points.map(function (point) {
      var anchor = point.anchor ? layer.body.querySelector('[data-ann-anchor="' + point.anchor + '"]') : null;
      var anchorRect = anchor ? anchor.getBoundingClientRect() : rect;
      return {
        x: anchorRect.left - rect.left + point.x * anchorRect.width,
        y: anchorRect.top - rect.top + point.y * anchorRect.height,
      };
    });
  }

  function renderAllImpl() {
    renderBody();
    renderDraft();
    renderLegacy();
  }

  function renderAll() {
    diagnosticMeasure('renderAll', renderAllImpl);
  }

  function scheduleRender() {
    diagnosticCount('schedule-render');
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(function () {
      renderFrame = 0;
      renderAll();
    });
  }

  function scheduleDraftRender() {
    diagnosticCount('schedule-draft-render');
    if (draftFrame) return;
    draftFrame = requestAnimationFrame(function () {
      draftFrame = 0;
      renderDraft();
    });
  }

  function distanceToSegment(point, start, end) {
    return handwriting.distanceToSegment(point, start, end);
  }

  function hitsMappedStroke(mapped, point, radius) {
    return handwriting.hitsMappedStroke(mapped, point, radius);
  }

  function eraseAt(event) {
    var contentRect = getContentRect();
    var point = {
      x: event.clientX - contentRect.left - content.clientLeft,
      y: event.clientY - contentRect.top - content.clientTop,
    };
    var radius = settings.eraserSize / 2;
    var removed = [];
    var layoutCache = new Map();
    for (var index = strokes.length - 1; index >= 0; index -= 1) {
      var stroke = strokes[index];
      var hit = false;
      if (stroke.coordinateSpace === 'legacy-anchor-normalized-v1') {
        var layer = legacyLayers.find(function (candidate) {
          return candidate.kpId === stroke.legacyKpId;
        });
        if (!layer || stroke.unmatched) continue;
        var layerRect = layer.body.getBoundingClientRect();
        var layerPoint = {
          x: event.clientX - layerRect.left,
          y: event.clientY - layerRect.top,
        };
        hit = hitsMappedStroke(mapLegacyStroke(stroke, layer), layerPoint, radius);
      } else {
        var anchorId = stroke.points[0].anchor;
        if (!isAnchorVisible(anchorId)) continue;
        var layout = layoutCache.get(anchorId);
        if (!layout) {
          layout = getLayout(anchorId);
          layoutCache.set(anchorId, layout);
        }
        if (isStrokePositionCollapsed(stroke, layout)) continue;
        var mapped = stroke.points.map(function (item) {
          return mapPoint(item, layout);
        });
        hit = hitsMappedStroke(mapped, point, radius);
      }
      if (hit) removed.push(stroke);
    }
    if (removed.length) {
      history.removeMany(removed.map(function (stroke) { return stroke.id; }));
      syncStrokes();
      var deletion = {
        ids: removed.map(function (stroke) { return stroke.id; }),
        historyRollback: historyRollback(null),
      };
      if (routing) deletion.routeId = activeRouteId;
      post('STROKES_DELETE', deletion);
      scheduleRender();
      historyState();
    }
  }

  function acceptedPointer(event) {
    return handwriting.acceptsPointer(event, settings);
  }

  function capturePointer(element, pointerId) {
    try {
      element.setPointerCapture(pointerId);
    } catch (error) {
      // Synthetic events and older browsers may not support capture.
    }
  }

  function releasePointer(element, pointerId) {
    try {
      element.releasePointerCapture(pointerId);
    } catch (error) {
      // Capture may already be gone.
    }
  }

  function cancelActiveInput() {
    if (draftFrame) cancelAnimationFrame(draftFrame);
    draftFrame = 0;
    if (activeDraw) {
      releasePointer(activeDraw.element, activeDraw.pointerId);
      activeDraw = null;
      diagnosticEvent('handwriting-end');
    }
    if (activeErase) {
      releasePointer(activeErase.element, activeErase.pointerId);
      activeErase = null;
      hideEraserCursor();
    }
    renderDraft();
  }

  function onPointerDown(event) {
    if (updateLocked) return;
    if (!ready || !acceptedPointer(event)) return;
    if (routing && (!bootstrap.interactive || !routeReady || !routeWritingReady)) return;
    if (routing) {
      var pointerTarget = event.target;
      if (pointerTarget === inputLayer) {
        var pointerCandidates = typeof document.elementsFromPoint === 'function'
          ? document.elementsFromPoint(event.clientX, event.clientY)
          : [document.elementFromPoint(event.clientX, event.clientY)];
        pointerTarget = pointerCandidates.find(function (candidate) {
          return candidate && candidate !== inputLayer && content.contains(candidate);
        }) || null;
      }
      if (pointerTarget && isInteractiveAnnotationTarget(pointerTarget)) return;
    }
    if (activeDraw || activeErase) return;
    diagnosticCount('pointerdown');
    diagnosticPointer(event);
    event.preventDefault();
    updateEraserCursor(event);
    if (settings.tool === 'eraser') {
      activeErase = { pointerId: event.pointerId, element: document.body };
      capturePointer(document.body, event.pointerId);
      eraseAt(event);
      diagnosticEvent('handwriting-end');
      return;
    }
    diagnosticEvent('handwriting-start');
    var anchor = findAnchor(event.target, event.clientX, event.clientY);
    if (routing && (!anchor.id || !anchor.rect || !isRoutedBodyAnchor(anchor.id))) return;
    var layout = {
      contentRect: getContentRect(),
      logicalWidth: settings.bodyLogicalWidth,
      anchorId: anchor.id,
      anchorRect: anchor.rect,
    };
    var now = new Date().toISOString();
    var stroke = {
      id: createId(),
      documentId: documentId,
      revisionId: revisionId,
      surface: 'body',
      tool: settings.tool,
      color: settings.color,
      size: settings.size,
      opacity: settings.tool === 'highlighter' ? 0.35 : 1,
      coordinateSpace: routing
        ? 'body-anchor-relative-v2'
        : bootstrap.adapterPlan && bootstrap.adapterPlan.annotationMode === 'region'
        ? 'body-region-fixed-v1'
        : anchor.id && anchor.rect
          ? 'body-anchor-relative-v2'
          : 'body-fixed-width-v1',
      logicalWidth: settings.bodyLogicalWidth,
      points: [capturePoint(event.clientX, event.clientY, pressureOrFallback(event.pressure), layout)],
      createdAt: now,
      updatedAt: now,
    };
    if (routing) stroke.routeId = activeRouteId;
    activeDraw = { stroke: stroke, pointerId: event.pointerId, element: document.body, layout: layout };
    capturePointer(document.body, event.pointerId);
    scheduleDraftRender();
  }

  function onPointerMove(event) {
    if (activeDraw || activeErase) {
      diagnosticCount('pointermove');
      diagnosticPointer(event);
    }
    updateEraserCursor(event);
    if (activeErase && activeErase.pointerId === event.pointerId) {
      event.preventDefault();
      eraseAt(event);
      return;
    }
    if (!activeDraw || activeDraw.pointerId !== event.pointerId) return;
    event.preventDefault();
    handwriting.appendPointerSamples(
      activeDraw.stroke.points,
      event,
      function (sample) {
        return capturePoint(sample.clientX, sample.clientY, pressureOrFallback(sample.pressure), activeDraw.layout);
      },
      0.0005,
    );
    scheduleDraftRender();
  }

  function finishPointer(event, cancelled) {
    if (activeErase && activeErase.pointerId === event.pointerId) {
      releasePointer(activeErase.element, event.pointerId);
      activeErase = null;
      if (event.pointerType === 'touch') hideEraserCursor();
      return;
    }
    if (!activeDraw || activeDraw.pointerId !== event.pointerId) return;
    diagnosticCount('pointerup');
    diagnosticPointer(event);
    event.preventDefault();
    var draw = activeDraw;
    activeDraw = null;
    releasePointer(draw.element, event.pointerId);
    if (cancelled) {
      diagnosticEvent('handwriting-end');
      scheduleRender();
      return;
    }
    var finalPoint = capturePoint(
      event.clientX,
      event.clientY,
      pressureOrFallback(event.pressure),
      draw.layout,
    );
    var lastPoint = draw.stroke.points[draw.stroke.points.length - 1];
    if (Math.abs(finalPoint.x - lastPoint.x) + Math.abs(finalPoint.y - lastPoint.y) > 0.0005) {
      draw.stroke.points.push(finalPoint);
    }
    draw.stroke.updatedAt = new Date().toISOString();
    addStroke(draw.stroke);
    post('STROKE_COMMIT', { stroke: draw.stroke, historyRollback: historyRollback(null) });
    renderDraft();
    appendMappedStroke(overlay, draw.stroke, new Map());
    historyState();
    diagnosticEvent('handwriting-end');
  }

  function onLostPointerCapture(event) {
    if (activeDraw && activeDraw.pointerId === event.pointerId) finishPointer(event, true);
    if (activeErase && activeErase.pointerId === event.pointerId) {
      activeErase = null;
      hideEraserCursor();
    }
  }

  function cacheOutlineOffsets() {
    outlineOffsetHeight = document.documentElement.scrollHeight;
    var items = routing ? outline.filter(function (item) { return item.routeId === activeRouteId; }) : outline;
    outlineOffsets = items.map(function (item) {
      var element = document.getElementById(routing ? item.targetId || item.id : item.id);
      return {
        item: item,
        top: element ? element.getBoundingClientRect().top + window.scrollY : null,
      };
    });
  }

  function sendProgress() {
    if (routing && (!routeReady || routeProgressSuppressed || !activeRouteId)) return;
    var documentHeight = document.documentElement.scrollHeight;
    diagnosticCount('scroll-height-read');
    if (!outlineOffsets || documentHeight !== outlineOffsetHeight) cacheOutlineOffsets();
    var threshold = window.scrollY + 120;
    var current = null;
    for (var index = 0; index < outlineOffsets.length; index += 1) {
      var entry = outlineOffsets[index];
      if (entry.top !== null && entry.top <= threshold) current = entry.item;
    }
    if (!current && routing) {
      current = outline.find(function (item) { return item.routeId === activeRouteId; }) || null;
    }
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var progress = {
      anchorId: current ? current.id : null,
      scrollY: window.scrollY,
      ratio: Math.max(0, Math.min(1, window.scrollY / maxScroll)),
      offset: 0,
    };
    if (routing) {
      progress.routeId = activeRouteId;
      progress.epoch = routeEpoch;
    }
    post('PROGRESS', progress);
  }

  function scheduleProgress() {
    if (progressTimer) return;
    progressTimer = setTimeout(function () {
      progressTimer = 0;
      sendProgress();
    }, 120);
  }

  function bindEvents() {
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', function (event) { finishPointer(event, false); }, true);
    window.addEventListener('pointercancel', function (event) { finishPointer(event, true); }, true);
    window.addEventListener('lostpointercapture', onLostPointerCapture, true);
    window.addEventListener('pointerout', function (event) {
      if (!event.relatedTarget) hideEraserCursor();
    }, true);
    window.addEventListener('blur', hideEraserCursor);
    window.addEventListener('scroll', function () {
      diagnosticCount('scroll');
      if (diagnosticsEnabled && !diagnosticsScrollActive) {
        diagnosticsScrollActive = true;
        diagnosticEvent('scroll-start');
      }
      if (diagnosticsEnabled) {
        if (diagnosticsScrollTimer) clearTimeout(diagnosticsScrollTimer);
        diagnosticsScrollTimer = setTimeout(function () {
          diagnosticsScrollTimer = 0;
          diagnosticsScrollActive = false;
          diagnosticEvent('scroll-end');
        }, 250);
      }
      scheduleProgress();
    }, { passive: true });
    window.addEventListener('resize', function () {
      diagnosticCount('window-resize');
      outlineOffsets = null;
      scheduleRender();
    }, { passive: true });
  }

  function handleMessage(message) {
    if (!validMessage(message)) return;
    var payload = message.payload || {};
    switch (message.type) {
      case 'SET_MODE':
        settings.mode = payload.mode;
        applyInteractionMode();
        break;
      case 'SET_TOOL':
        settings.tool = payload.tool;
        if (settings.tool !== 'eraser') hideEraserCursor();
        break;
      case 'SET_COLOR':
        settings.color = payload.color;
        break;
      case 'SET_SIZE':
        settings.size = payload.size;
        break;
      case 'SET_ERASER_SIZE':
        settings.eraserSize = payload.size;
        if (eraserCursor && eraserCursor.style.display === 'block') {
          eraserCursor.style.width = payload.size + 'px';
          eraserCursor.style.height = payload.size + 'px';
        }
        break;
      case 'SET_TOUCH_DRAW':
        settings.touchDraw = payload.enabled;
        break;
      case 'SET_DIAGNOSTICS':
        setDiagnosticsEnabled(payload.enabled);
        break;
      case 'LOAD_STROKES':
        if (routing && !routeReady) break;
        history.replaceAll(prepareRoutedStrokes(payload.strokes).slice());
        syncStrokes();
        renderAll();
        historyState();
        break;
      case 'SYNC_STROKES':
        if (routing && !routeReady) break;
        history.reconcile(
          prepareRoutedStrokes(payload.strokes).slice(),
          payload.affectedIds.slice(),
          payload.historyRollback,
        );
        syncStrokes();
        renderAll();
        historyState();
        break;
      case 'UNDO':
      case 'REDO': {
        var changes = applyHistory(message.type === 'UNDO' ? 'undo' : 'redo');
        if (changes) {
          var rollback = historyRollback(message.type === 'UNDO' ? 'undo' : 'redo');
          if (changes.removed.length) {
            var deletion = {
              ids: changes.removed.map(function (stroke) { return stroke.id; }),
              historyRollback: rollback,
            };
            if (routing) deletion.routeId = activeRouteId;
            post('STROKES_DELETE', deletion);
          }
          if (changes.added.length) post('STROKES_COMMIT', { strokes: changes.added, historyRollback: rollback });
          scheduleRender();
          historyState();
        }
        break;
      }
      case 'CLEAR': {
        if (routing && (!routeReady || payload.routeId !== activeRouteId)) break;
        history.removeMany(payload.strokeIds);
        syncStrokes();
        scheduleRender();
        historyState();
        break;
      }
      case 'CANCEL_ACTIVE_INPUT':
        cancelActiveInput();
        post('ACTIVE_INPUT_CANCELLED');
        break;
      case 'NAVIGATE': {
        if (routing) {
          postRouteError(null, '动态路由教材必须使用受控路由导航。');
          break;
        }
        var target = document.getElementById(payload.id) || document.querySelector('[data-studyhtml-anchor="' + payload.id + '"]');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }
      case 'ROUTE_NAVIGATE':
        beginRouteNavigation(payload);
        break;
      case 'RESTORE_PROGRESS':
        if (routing && (!routeReady || !activeRouteId)) break;
        if (routing) {
          routeProgressSuppressed = false;
          routeWritingReady = isRoutedBodyAnchor(activeRouteTargetId);
          applyInteractionMode();
        }
        window.scrollTo({ top: payload.scrollY, behavior: 'auto' });
        scheduleRender();
        sendProgress();
        break;
      case 'REQUEST_PROGRESS':
        sendProgress();
        break;
      case 'PREPARE_UPDATE':
        if (activeDraw || activeErase) {
          post('UPDATE_PREPARED', { activeInput: true });
          break;
        }
        updateLocked = true;
        sendProgress();
        post('UPDATE_PREPARED', { activeInput: false });
        break;
      case 'CANCEL_UPDATE_PREPARATION':
        updateLocked = false;
        break;
      case 'CONFIRM_DOCUMENT':
        post('DOCUMENT_CONFIRMED', { challenge: payload.challenge });
        break;
      case 'HISTORY_COMMITTED':
        if (payload.historyInstanceId === history.instanceId) history.releaseCommand(payload.commandId);
        break;
      default:
        break;
    }
  }

  function activateDeferredScripts() {
    Array.prototype.forEach.call(
      document.querySelectorAll('script[data-studyhtml-deferred-script]'),
      function (original) {
        var replacement = document.createElement('script');
        Array.prototype.forEach.call(original.attributes, function (attribute) {
          if (attribute.name === 'type' || attribute.name.indexOf('data-studyhtml-') === 0) return;
          replacement.setAttribute(attribute.name, attribute.value);
        });
        var originalType = original.getAttribute('data-studyhtml-original-type');
        if (originalType) replacement.setAttribute('type', originalType);
        replacement.textContent = original.textContent;
        original.parentNode.insertBefore(replacement, original);
        original.parentNode.removeChild(original);
      },
    );
  }

  function initialize() {
    if (routingDeclared && !routing) {
      postRouteError(null, '动态路由清单无效，已停止初始化。');
      return;
    }
    var rootSelector = routing
      ? routing.rootSelector
      : bootstrap.adapterPlan && bootstrap.adapterPlan.rootSelector;
    if (routing) {
      var roots = document.querySelectorAll(routing.rootSelector);
      if (roots.length !== 1) {
        postRouteError(null, '动态路由的稳定正文根容器必须唯一。');
        return;
      }
      content = roots[0];
      routeRoot = content;
    } else {
      content = document.querySelector(rootSelector || 'main .page, main, article, [data-study-root], body');
    }
    if (!routing) restoreRuntimeAnchorIds(bootstrap.bodyStrokeAnchorIds);
    markCollapsibleAnchors();
    outline = collectOutline();
    assignLegacyAnchors();
    observeContentSize();
    createEraserCursor();
    bindEvents();
    applyInteractionMode();
    ready = true;
    renderAll();
    var readyPayload = {
      adapter: bootstrap.adapter,
      runtimeVersion: runtimeVersion,
      title: document.title || bootstrap.title || '',
      outline: outline,
      demos: Array.prototype.map.call(document.querySelectorAll('[data-demo]'), function (element) {
        return element.getAttribute('data-demo');
      }),
      mathCount: document.querySelectorAll('mjx-container').length,
      canvasCount: document.querySelectorAll('canvas').length,
    };
    if (routing) readyPayload.routing = routingMetadata();
    post('READY', readyPayload);
    historyState();
    flushRouterReady();
    if (diagnosticsEnabled) diagnosticEvent('runtime-ready');
    return Promise.resolve()
      .then(function () {
        return new Promise(function (resolve) { requestAnimationFrame(resolve); });
      })
      .then(function () {
        activateDeferredScripts();
        if (bootstrap.interactive && window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
          return window.MathJax.startup.promise;
        }
        return null;
      })
      .catch(function () {
        return null;
      })
      .then(function () {
        if (document.fonts && document.fonts.ready) return document.fonts.ready;
        return null;
      })
      .then(function () {
        outlineOffsets = null;
        scheduleRender();
        diagnosticEvent('mathjax-complete');
        scheduleLayoutSettled();
      });
  }

  window.addEventListener('message', function (event) {
    if (port) return;
    var data = event.data;
    if (
      event.source !== window.parent ||
      (bootstrap.parentOrigin && event.origin !== bootstrap.parentOrigin) ||
      !isRecord(data) ||
      data.type !== 'STUDYHTML_INIT' ||
      data.sessionId !== sessionId ||
      data.nonce !== bootstrap.nonce ||
      !event.ports ||
      !event.ports[0]
    ) return;
    port = event.ports[0];
    port.onmessage = function (messageEvent) {
      handleMessage(messageEvent.data);
    };
    whenReady().then(initialize).catch(function (error) {
      post('ERROR', { message: error && error.message ? error.message : String(error) });
    });
  });

  window.StudyHTMLRuntime = {
    getState: function () {
      return {
        ready: ready,
        runtimeVersion: runtimeVersion,
        diagnosticsEnabled: diagnosticsEnabled,
        settings: Object.assign({}, settings),
        strokes: JSON.parse(JSON.stringify(strokes)),
        routeId: activeRouteId,
        routeEpoch: routeEpoch,
        routeReady: routeReady,
      };
    },
  };
  if (routing && bootstrap.interactive) {
    window.StudyHTMLRouter = {
      register: registerRouteAdapter,
    };
    window.StudyHTMLRuntime.requestRouteNavigation = requestInternalRouteNavigation;
    window.StudyHTMLRuntime.reportRouteReady = reportRouteReady;
  }
  window.dispatchEvent(new window.Event('studyhtml:runtime-ready'));
})();
