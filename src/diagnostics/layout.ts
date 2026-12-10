export interface OuterLayoutSnapshot {
  at: number;
  viewport: {
    width: number;
    height: number;
    visualViewport: { width: number; height: number; offsetTop: number; scale: number } | null;
    devicePixelRatio: number;
    orientation: string;
    displayMode: string;
  };
  readerPage: ReturnType<typeof elementLayout> | null;
  workspace: ReturnType<typeof elementLayout> | null;
  stage: ReturnType<typeof elementLayout> | null;
  scroll: ReturnType<typeof elementLayout> | null;
  frame: ReturnType<typeof elementLayout> | null;
  gridTemplateRows: string;
  gridTemplateColumns: string;
  sidebars: { toc: string; notes: string };
  chrome: {
    header: ReturnType<typeof elementLayout> | null;
    toolbar: ReturnType<typeof elementLayout> | null;
    pwaNotice: ReturnType<typeof elementLayout> | null;
    notices: ReturnType<typeof elementLayout> | null;
  };
  safeArea: { top: string; right: string; bottom: string; left: string };
  unusedBottomPx: number;
  viewportBottomPx: number;
  readerBottomGapPx: number;
}

function elementLayout(element: Element | null) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left },
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    display: style.display,
    position: style.position,
    overflow: style.overflow,
    padding: style.padding,
  };
}

function displayMode(): string {
  if (typeof matchMedia !== 'function') return 'unavailable';
  for (const mode of ['standalone', 'minimal-ui', 'fullscreen']) {
    if (matchMedia(`(display-mode: ${mode})`).matches) return mode;
  }
  return 'browser';
}

export function collectOuterLayout(): OuterLayoutSnapshot | null {
  const page = document.querySelector('.reader-page');
  if (!page) return null;
  const workspace = page.querySelector('.reader-workspace');
  const stage = page.querySelector('.document-stage');
  const scroll = page.querySelector('.document-scroll');
  const frame = page.querySelector('.document-frame');
  const workspaceLayout = elementLayout(workspace);
  const frameLayout = elementLayout(frame);
  const pageLayout = elementLayout(page);
  const workspaceStyle = workspace ? getComputedStyle(workspace) : null;
  const pageStyle = getComputedStyle(page);
  const toc = page.querySelector('.toc-panel');
  const notes = page.querySelector('.notes-panel');
  const tocClosed = workspace?.classList.contains('toc-is-closed');
  const notesClosed = workspace?.classList.contains('notes-is-closed');
  const visual = globalThis.visualViewport;
  const viewportBottomPx = visual ? visual.height + visual.offsetTop : innerHeight;

  return {
    at: Date.now(),
    viewport: {
      width: innerWidth,
      height: innerHeight,
      visualViewport: visual
        ? { width: visual.width, height: visual.height, offsetTop: visual.offsetTop, scale: visual.scale }
        : null,
      devicePixelRatio,
      orientation: screen.orientation?.type || (innerWidth >= innerHeight ? 'landscape' : 'portrait'),
      displayMode: displayMode(),
    },
    readerPage: pageLayout,
    workspace: workspaceLayout,
    stage: elementLayout(stage),
    scroll: elementLayout(scroll),
    frame: frameLayout,
    gridTemplateRows: workspaceStyle?.gridTemplateRows || '',
    gridTemplateColumns: workspaceStyle?.gridTemplateColumns || '',
    sidebars: {
      toc: tocClosed || (toc ? getComputedStyle(toc).display === 'none' : false) ? 'none' : 'visible',
      notes: notesClosed || (notes ? getComputedStyle(notes).display === 'none' : false) ? 'none' : 'visible',
    },
    chrome: {
      header: elementLayout(page.querySelector('.reader-header')),
      toolbar: elementLayout(page.querySelector('.handwriting-toolbar')),
      pwaNotice: elementLayout(document.querySelector('.pwa-notice')),
      notices: elementLayout(page.querySelector('.reader-notices')),
    },
    safeArea: {
      top: pageStyle.paddingTop,
      right: pageStyle.paddingRight,
      bottom: pageStyle.paddingBottom,
      left: pageStyle.paddingLeft,
    },
    unusedBottomPx: workspaceLayout && frameLayout
      ? Math.max(0, workspaceLayout.rect.bottom - frameLayout.rect.bottom)
      : 0,
    viewportBottomPx,
    readerBottomGapPx: pageLayout ? viewportBottomPx - pageLayout.rect.bottom : 0,
  };
}
