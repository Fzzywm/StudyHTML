const ROUTE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isValidRouteId(value: unknown): value is string {
  return typeof value === 'string' && ROUTE_ID_PATTERN.test(value);
}

export function hasValidRoutedBodyAnchor(value: unknown): boolean {
  if (!isRecord(value) || value.coordinateSpace !== 'body-anchor-relative-v2' || !Array.isArray(value.points)) {
    return false;
  }
  const first = value.points[0];
  if (!isRecord(first) || !isValidRouteId(first.anchor)) return false;
  return value.points.every((point) => isRecord(point) && point.anchor === first.anchor);
}
