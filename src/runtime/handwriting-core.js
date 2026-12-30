(function (root) {
  'use strict';

  function isFinite(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function pressureOrFallback(pressure) {
    return isFinite(pressure) && pressure > 0 ? Math.max(0, Math.min(1, pressure)) : 0.5;
  }

  function pointerSamples(event) {
    var samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
    return samples.length ? samples : [event];
  }

  function appendPointerSamples(points, event, capture, epsilon) {
    var threshold = isFinite(epsilon) ? epsilon : 0.01;
    pointerSamples(event).forEach(function (sample) {
      var point = capture(sample);
      var previous = points[points.length - 1];
      if (!previous) {
        points.push(point);
        return;
      }
      var moved = Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) > threshold;
      var pressureChanged = Math.abs(point.pressure - previous.pressure) > 0.01;
      if (moved || pressureChanged) points.push(point);
    });
  }

  function captureBodyPoint(clientX, clientY, layout, pressure) {
    return {
      x: (clientX - layout.contentRect.left) / Math.max(1, layout.logicalWidth),
      y: clientY - layout.contentRect.top,
      pressure: pressure,
      anchor: layout.anchorId || '',
      anchorY: layout.anchorRect ? clientY - layout.anchorRect.top : undefined,
    };
  }

  function captureAnchoredBodyPoint(clientX, clientY, layout, pressure) {
    var point = captureBodyPoint(clientX, clientY, layout, pressure);
    if (!layout.anchorRect || !layout.anchorId) return point;
    point.anchorX = (clientX - layout.anchorRect.left) / Math.max(1, layout.anchorRect.width);
    point.anchorOffsetY = (clientY - layout.anchorRect.top) / Math.max(1, layout.anchorRect.height);
    return point;
  }

  function mapBodyPoint(point, layout) {
    var anchorMatches = Boolean(
      layout.anchorId &&
      point.anchor === layout.anchorId &&
      layout.anchorRect &&
      isFinite(point.anchorY),
    );
    var y = anchorMatches
      ? layout.anchorRect.top - layout.contentRect.top + point.anchorY
      : point.y;
    return {
      x: layout.contentRect.left + point.x * layout.logicalWidth,
      y: layout.contentRect.top + y,
    };
  }

  function mapAnchoredBodyPoint(point, layout) {
    var anchorMatches = Boolean(
      layout.anchorId &&
      point.anchor === layout.anchorId &&
      layout.anchorRect &&
      isFinite(point.anchorX) &&
      isFinite(point.anchorOffsetY),
    );
    if (!anchorMatches) return mapBodyPoint(point, layout);
    return {
      x: layout.anchorRect.left + point.anchorX * layout.anchorRect.width,
      y: layout.anchorRect.top + point.anchorOffsetY * layout.anchorRect.height,
    };
  }

  function captureNotePoint(clientX, clientY, displayedRect, logicalWidth, logicalHeight, pressure) {
    return {
      x: ((clientX - displayedRect.left) / Math.max(1, displayedRect.width)) * logicalWidth,
      y: ((clientY - displayedRect.top) / Math.max(1, displayedRect.height)) * logicalHeight,
      pressure: pressure,
    };
  }

  function mapNotePoint(point, displayedRect, logicalWidth, logicalHeight) {
    return {
      x: displayedRect.left + (point.x / logicalWidth) * displayedRect.width,
      y: displayedRect.top + (point.y / logicalHeight) * displayedRect.height,
    };
  }

  function distanceToSegment(point, start, end) {
    var dx = end.x - start.x;
    var dy = end.y - start.y;
    if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y);
    var t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
  }

  function hitsMappedStroke(mapped, point, radius) {
    var hit = mapped.length === 1 && Math.hypot(point.x - mapped[0].x, point.y - mapped[0].y) <= radius;
    for (var cursor = 1; cursor < mapped.length && !hit; cursor += 1) {
      hit = distanceToSegment(point, mapped[cursor - 1], mapped[cursor]) <= radius;
    }
    return hit;
  }

  function acceptsPointer(event, settings) {
    if (settings.mode === 'read') return false;
    if (event.pointerType === 'pen') return true;
    if (event.pointerType === 'mouse') return settings.mode === 'write';
    if (event.pointerType !== 'touch') return false;
    return settings.touchDraw;
  }

  function isStraightLineEnabled(settings, tool) {
    if (!settings) return false;
    if (tool === 'pen') return Boolean(settings.penStraightLine);
    if (tool === 'highlighter') return Boolean(settings.highlighterStraightLine);
    return false;
  }

  function updateStraightLinePoints(points, endPoint, epsilon) {
    var threshold = isFinite(epsilon) ? epsilon : 0.01;
    if (!points.length) {
      points.push(endPoint);
      return;
    }
    var start = points[0];
    var normalizedEnd = Object.assign({}, endPoint, { pressure: start.pressure });
    var moved = Math.abs(normalizedEnd.x - start.x) + Math.abs(normalizedEnd.y - start.y) > threshold;
    if (!moved) {
      points.length = 1;
      return;
    }
    if (points.length === 1) points.push(normalizedEnd);
    else points[1] = normalizedEnd;
    points.length = 2;
  }

  function createHistoryInstanceId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'history-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  function StrokeHistory() {
    this.strokes = new Map();
    this.undoStack = [];
    this.redoStack = [];
    this.commands = new Map();
    this.pendingCommands = new Map();
    this.nextCommandId = 1;
    this.nextSequence = 1;
    this.lastCommand = null;
    this.instanceId = createHistoryInstanceId();
  }

  function insertCommand(stack, command) {
    var index = stack.findIndex(function (candidate) { return candidate.sequence > command.sequence; });
    if (index === -1) stack.push(command);
    else stack.splice(index, 0, command);
  }

  Object.defineProperty(StrokeHistory.prototype, 'canUndo', {
    get: function () { return this.undoStack.length > 0; },
  });

  Object.defineProperty(StrokeHistory.prototype, 'canRedo', {
    get: function () { return this.redoStack.length > 0; },
  });

  StrokeHistory.prototype.list = function () {
    return Array.from(this.strokes.values());
  };

  StrokeHistory.prototype.replaceAll = function (strokes) {
    this.strokes.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.commands.clear();
    this.pendingCommands.clear();
    this.lastCommand = null;
    strokes.forEach(function (stroke) { this.strokes.set(stroke.id, stroke); }, this);
  };

  StrokeHistory.prototype.pruneCommands = function () {
    var active = new Set();
    this.undoStack.concat(this.redoStack).forEach(function (command) { active.add(command.id); });
    this.commands.forEach(function (command, id) {
      if (!active.has(id) && !this.pendingCommands.has(id)) this.commands.delete(id);
    }, this);
  };

  StrokeHistory.prototype.retainCommand = function (id) {
    if (!this.commands.has(id)) return;
    this.pendingCommands.set(id, (this.pendingCommands.get(id) || 0) + 1);
  };

  StrokeHistory.prototype.releaseCommand = function (id) {
    var count = this.pendingCommands.get(id) || 0;
    if (count <= 1) this.pendingCommands.delete(id);
    else this.pendingCommands.set(id, count - 1);
    this.pruneCommands();
  };

  StrokeHistory.prototype.reconcile = function (strokes, affectedIds, rollback) {
    var affected = new Set(affectedIds || []);
    this.strokes.clear();
    strokes.forEach(function (stroke) { this.strokes.set(stroke.id, stroke); }, this);
    if (rollback && (typeof rollback.historyInstanceId !== 'string' || rollback.historyInstanceId !== this.instanceId)) return;
    if (rollback && isFinite(rollback.commandId)) {
      var failedCommand = this.commands.get(rollback.commandId);
      if (!failedCommand) return;
      this.undoStack = this.undoStack.filter(function (candidate) { return candidate !== failedCommand; });
      this.redoStack = this.redoStack.filter(function (candidate) { return candidate !== failedCommand; });
      if (rollback.stack === 'undo' || rollback.stack === 'redo') {
        insertCommand(rollback.stack === 'undo' ? this.undoStack : this.redoStack, failedCommand);
      }
      if (this.lastCommand === failedCommand) this.lastCommand = null;
      this.releaseCommand(failedCommand.id);
      return;
    }
    var filterStack = function (stack) {
      return stack.flatMap(function (command) {
        if (command.type === 'add') return affected.has(command.stroke.id) ? [] : [command];
        var remaining = command.strokes.filter(function (stroke) { return !affected.has(stroke.id); });
        if (remaining.length === command.strokes.length) return [command];
        if (!remaining.length) return [];
        command.strokes = remaining;
        return [command];
      });
    };
    this.undoStack = filterStack(this.undoStack);
    this.redoStack = filterStack(this.redoStack);
    this.pruneCommands();
  };

  StrokeHistory.prototype.pushUndo = function (command) {
    command.id = this.nextCommandId++;
    command.sequence = this.nextSequence++;
    this.commands.set(command.id, command);
    this.lastCommand = command;
    this.undoStack.push(command);
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    this.pruneCommands();
  };

  StrokeHistory.prototype.add = function (stroke) {
    this.strokes.set(stroke.id, stroke);
    this.pushUndo({ type: 'add', stroke: stroke });
  };

  StrokeHistory.prototype.remove = function (id) {
    var stroke = this.strokes.get(id);
    if (!stroke) return null;
    this.strokes.delete(id);
    this.pushUndo({ type: 'remove', strokes: [stroke] });
    return stroke;
  };

  StrokeHistory.prototype.removeMany = function (ids) {
    var removed = [];
    var seen = new Set();
    ids.forEach(function (id) {
      if (seen.has(id)) return;
      seen.add(id);
      var stroke = this.strokes.get(id);
      if (!stroke) return;
      this.strokes.delete(id);
      removed.push(stroke);
    }, this);
    if (removed.length) this.pushUndo({ type: 'remove', strokes: removed });
    return removed;
  };

  StrokeHistory.prototype.clear = function () {
    return this.removeMany(this.list().map(function (stroke) { return stroke.id; }));
  };

  StrokeHistory.prototype.apply = function (direction) {
    var source = direction === 'undo' ? this.undoStack : this.redoStack;
    var target = direction === 'undo' ? this.redoStack : this.undoStack;
    var command = source.pop();
    if (!command) return null;
    this.lastCommand = command;
    var added = [];
    var removed = [];
    if (command.type === 'add') {
      var exists = this.strokes.has(command.stroke.id);
      if (direction === 'undo' && exists) {
        this.strokes.delete(command.stroke.id);
        removed.push(command.stroke);
      }
      if (direction === 'redo' && !exists) {
        this.strokes.set(command.stroke.id, command.stroke);
        added.push(command.stroke);
      }
    } else {
      command.strokes.forEach(function (stroke) {
        var exists = this.strokes.has(stroke.id);
        if (direction === 'undo' && !exists) {
          this.strokes.set(stroke.id, stroke);
          added.push(stroke);
        }
        if (direction === 'redo' && exists) {
          this.strokes.delete(stroke.id);
          removed.push(stroke);
        }
      }, this);
    }
    target.push(command);
    return { added: added, removed: removed };
  };

  StrokeHistory.prototype.undoChanges = function () {
    return this.apply('undo');
  };

  StrokeHistory.prototype.redoChanges = function () {
    return this.apply('redo');
  };

  StrokeHistory.prototype.undo = function () {
    return this.apply('undo') !== null;
  };

  StrokeHistory.prototype.redo = function () {
    return this.apply('redo') !== null;
  };

  var api = {
    pressureOrFallback: pressureOrFallback,
    pointerSamples: pointerSamples,
    appendPointerSamples: appendPointerSamples,
    captureBodyPoint: captureBodyPoint,
    captureAnchoredBodyPoint: captureAnchoredBodyPoint,
    mapBodyPoint: mapBodyPoint,
    mapAnchoredBodyPoint: mapAnchoredBodyPoint,
    captureNotePoint: captureNotePoint,
    mapNotePoint: mapNotePoint,
    distanceToSegment: distanceToSegment,
    hitsMappedStroke: hitsMappedStroke,
    acceptsPointer: acceptsPointer,
    isStraightLineEnabled: isStraightLineEnabled,
    updateStraightLinePoints: updateStraightLinePoints,
    StrokeHistory: StrokeHistory,
  };

  root.StudyHTMLHandwriting = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

// STUDYHTML_RUNTIME_EXPORT_START
const handwriting = globalThis.StudyHTMLHandwriting;
export const pressureOrFallback = handwriting.pressureOrFallback;
export const pointerSamples = handwriting.pointerSamples;
export const appendPointerSamples = handwriting.appendPointerSamples;
export const captureBodyPoint = handwriting.captureBodyPoint;
export const captureAnchoredBodyPoint = handwriting.captureAnchoredBodyPoint;
export const mapBodyPoint = handwriting.mapBodyPoint;
export const mapAnchoredBodyPoint = handwriting.mapAnchoredBodyPoint;
export const captureNotePoint = handwriting.captureNotePoint;
export const mapNotePoint = handwriting.mapNotePoint;
export const distanceToSegment = handwriting.distanceToSegment;
export const hitsMappedStroke = handwriting.hitsMappedStroke;
export const acceptsPointer = handwriting.acceptsPointer;
export const isStraightLineEnabled = handwriting.isStraightLineEnabled;
export const updateStraightLinePoints = handwriting.updateStraightLinePoints;
export const StrokeHistory = handwriting.StrokeHistory;
// STUDYHTML_RUNTIME_EXPORT_END
