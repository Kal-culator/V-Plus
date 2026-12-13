const LAYOUT_STYLE_ATTR = 'data-vtop-helper-style';
const LAYOUT_STYLE_VAL = 'layout-fix';
const CLEARANCE_ATTR = 'data-vtop-helper-clearance';

export const BASE_LAYOUT_FIX_CSS = `
#page_outline {
  padding-left: 0 !important;
  padding-right: 0 !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
  max-width: 100vw !important;
  overflow-x: hidden !important;
}

body > .container-fluid {
  padding-left: 0 !important;
  padding-right: 0 !important;
}

.row:has(> #page_outline) {
  margin-left: 0 !important;
  margin-right: 0 !important;
}

.hstack {
  display: flex !important;
  align-items: stretch !important;
  margin-top: 0 !important;
  padding-top: 0 !important;
  width: 100% !important;
  max-width: 100% !important;
}

#sidePanel {
  flex: 0 0 auto !important;
  margin-top: 0 !important;
  border-radius: 0 !important;
  z-index: 1030 !important;
}

.hstack > #core-container,
.hstack > #core-container.vw-100 {
  width: 100% !important;
  flex: 1 1 0% !important;
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}

@media (min-width: 576px) {
  body:has(#sidePanel) #sidePanel {
    position: fixed !important;
    left: 0 !important;
    top: 66px !important;
    bottom: 0 !important;
    height: calc(100vh - 66px) !important;
    width: 52px !important;
    min-width: 52px !important;
    z-index: 1030 !important;
  }

  body:has(#sidePanel) #core-container,
  body:has(#sidePanel) :is(#pageHolder, #page-holder):not(:has(#sidePanel)):not(#core-container *),
  body:has(#sidePanel) #page-wrapper:not(#core-container *),
  body:has(#sidePanel) #b5-pagewrapper:not(#core-container *),
  body:has(#sidePanel) .main-content:not(:has(#sidePanel)):not(#core-container *):not(#pageHolder *):not(#page-holder *) {
    padding-left: 68px !important;
    box-sizing: border-box !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
  }
}

@media (min-width: 992px) {
  body:has(#expandedSideBar.show) #core-container,
  body:has(#expandedSideBar.show) :is(#pageHolder, #page-holder):not(:has(#sidePanel)):not(#core-container *),
  body:has(#expandedSideBar.show) #page-wrapper:not(#core-container *),
  body:has(#expandedSideBar.show) #b5-pagewrapper:not(#core-container *),
  body:has(#expandedSideBar.show) .main-content:not(:has(#sidePanel)):not(#core-container *):not(#pageHolder *):not(#page-holder *),
  body:has(#sidePanel:is(.show, .expanded)) #core-container,
  body:has(#sidePanel:is(.show, .expanded)) :is(#pageHolder, #page-holder):not(:has(#sidePanel)):not(#core-container *),
  body:has(#sidePanel:is(.show, .expanded)) #page-wrapper:not(#core-container *),
  body:has(#sidePanel:is(.show, .expanded)) #b5-pagewrapper:not(#core-container *),
  body:has(#sidePanel:is(.show, .expanded)) .main-content:not(:has(#sidePanel)):not(#core-container *):not(#pageHolder *):not(#page-holder *) {
    padding-left: 280px !important;
  }
}

#b3wrapper,
#b5wrapper {
  padding-left: 0 !important;
  padding-right: 0 !important;
  box-sizing: border-box !important;
}

#page-wrapper,
#b5-pagewrapper,
#pageHolder,
.main-content {
  padding: 22px 24px !important;
  box-sizing: border-box !important;
  width: 100% !important;
  max-width: 100% !important;
  overflow: visible !important;
}

#main-section,
#core-container section.content {
  padding-left: 0 !important;
  padding-right: 0 !important;
  box-sizing: border-box !important;
  width: 100% !important;
  max-width: 100% !important;
}

#core-container .row,
.dataTables_wrapper .row {
  margin-left: 0 !important;
  margin-right: 0 !important;
}

#core-container :is(.col-md-12, .col-sm-12, .col-lg-12) {
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

#core-container .dataTables_wrapper {
  padding-left: 0 !important;
  padding-right: 0 !important;
  max-width: 100% !important;
  overflow-x: auto !important;
}

#core-container,
#page-wrapper,
#pageHolder,
#page-holder,
#b3wrapper,
#b5wrapper,
#b5-pagewrapper,
#main-section,
#core-container .container-fluid,
#core-container :is(.card, .card-body, .panel, .panel-body, .box, .box-body):not(.ls-wrap *) {
  transform: none !important;
  filter: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  isolation: auto !important;
  contain: none !important;
}

#core-container :is(.card, .card-body, .panel, .panel-body, .box, .box-body):has(table, .fixedTableContainer, .table-responsive):not(.ls-wrap *):not(:has(.g-recaptcha)):not(:has(embed, object[type*="pdf" i], iframe[src*="pdf" i])) {
  display: block !important;
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}

#core-container :is(.row, .d-flex):has(> table, > .fixedTableContainer, > .table-responsive, > [class*="col-xs-"], > form[action*="CreditDistribution" i]):not(.ls-wrap *):not(.bootstrap3-iso *) {
  display: flex !important;
  flex-direction: column !important;
  align-items: stretch !important;
  width: 100% !important;
  max-width: 100% !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
}

#page-wrapper.bootstrap3-iso .row:not(:has(> embed, > object[type*="pdf" i], > iframe[src*="pdf" i], > [class*="col-"] > embed, > [class*="col-"] > iframe[src*="pdf" i])),
.bootstrap3-iso .row:not(:has(> embed, > object[type*="pdf" i], > iframe[src*="pdf" i], > [class*="col-"] > embed, > [class*="col-"] > iframe[src*="pdf" i])) {
  display: block !important;
  clear: both !important;
  width: 100% !important;
  max-width: 100% !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
  box-sizing: border-box !important;
}

#page-wrapper.bootstrap3-iso .row::after,
.bootstrap3-iso .row::after {
  content: "";
  display: table;
  clear: both;
}

#page-wrapper.bootstrap3-iso .col-md-12,
.bootstrap3-iso .col-md-12 {
  width: 100% !important;
  flex: 0 0 100% !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}

#page-wrapper.bootstrap3-iso form,
#studentGradeView,
#studentGradeView div:has(> .row):not(.table-responsive) {
  display: flow-root !important;
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}

#core-container .col-xs-12 {
  width: 100% !important;
  max-width: 100% !important;
  flex: 0 0 auto !important;
  float: none !important;
  box-sizing: border-box !important;
}

.modal-backdrop {
  z-index: 1050 !important;
}

.modal.show,
.modal[style*="display: block" i] {
  z-index: 1060 !important;
  pointer-events: auto !important;
  padding-top: 72px !important;
  overflow-y: auto !important;
}

.modal-dialog,
.modal-content {
  pointer-events: auto !important;
}

#core-container .fixedTableContainer,
#core-container .table-responsive {
  width: 100% !important;
  max-width: 100% !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
  overflow-x: auto !important;
  box-sizing: border-box !important;
}

#core-container .fixedTableContainer > table:not(.tt-table),
#core-container .table-responsive > table:not(.tt-table) {
  width: 100% !important;
  margin-left: auto !important;
  margin-right: auto !important;
}
`;

export function ensureBaseLayoutFix(doc: Document): void {
  const targetParent = doc.head ?? doc.documentElement;
  if (!targetParent) {
    return;
  }
  const existing = doc.querySelector(
    `style[${LAYOUT_STYLE_ATTR}="${LAYOUT_STYLE_VAL}"]`,
  );
  if (existing) {
    if (existing.textContent !== BASE_LAYOUT_FIX_CSS) {
      existing.textContent = BASE_LAYOUT_FIX_CSS;
    }
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(LAYOUT_STYLE_ATTR, LAYOUT_STYLE_VAL);
  style.textContent = BASE_LAYOUT_FIX_CSS;
  targetParent.appendChild(style);
}

const SIDEBAR_GUTTER_PX = 16;
const CLEARANCE_TARGETS_SELECTOR =
  '#core-container, #b5-pagewrapper, #page-wrapper, #main-section, #pageHolder, #page-holder, .main-content';
const INNER_CLEARANCE_SELECTORS = [
  '#b5-pagewrapper',
  '#page-wrapper',
  '#main-section',
  '#pageHolder',
  '#page-holder',
  '.main-content',
] as const;

/**
 * Measure whether VTOP's collapsed #sidePanel (or expanded sidebar) overlaps main
 * content containers and enforce at least 68px (52px rail + 16px gutter) clearance
 * without downgrading CSS clearance or double-padding flex layouts.
 */
export function syncSidePanelClearance(doc: Document): void {
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const vtopHeader = doc.querySelector('#vtopHeader');
  if (vtopHeader instanceof HTMLElement && doc.body) {
    const headerRect = vtopHeader.getBoundingClientRect();
    if (headerRect.height > 0) {
      const minPadTop = Math.max(66, Math.ceil(headerRect.height));
      const currentPad = Number.parseFloat(doc.body.style.paddingTop || '0') || 0;
      if (Math.abs(currentPad - minPadTop) > 0.5) {
        doc.body.style.paddingTop = `${minPadTop}px`;
      }
    }
  }
  const clearanceTargets = doc.querySelectorAll(CLEARANCE_TARGETS_SELECTOR);
  if (!win || clearanceTargets.length === 0) {
    return;
  }

  for (const target of clearanceTargets) {
    if (target instanceof HTMLElement && target.hasAttribute(CLEARANCE_ATTR)) {
      target.style.removeProperty('padding-left');
      target.removeAttribute(CLEARANCE_ATTR);
    }
  }

  const expandedSideBar = doc.querySelector('#expandedSideBar.show');
  let activeRight = 0;

  if (expandedSideBar instanceof HTMLElement && win.innerWidth >= 992) {
    const expStyle = win.getComputedStyle(expandedSideBar);
    if (expStyle.display !== 'none' && expStyle.visibility !== 'hidden') {
      const expRect = expandedSideBar.getBoundingClientRect();
      if (expRect.width >= 180) {
        activeRight = Math.max(activeRight, expRect.right);
      }
    }
  }

  const sidePanel = doc.querySelector('#sidePanel');
  if (sidePanel instanceof HTMLElement) {
    const sideStyle = win.getComputedStyle(sidePanel);
    if (sideStyle.display !== 'none' && sideStyle.visibility !== 'hidden') {
      const sideRect = sidePanel.getBoundingClientRect();
      const toolbar = sidePanel.querySelector('.btn-toolbar, .btn-group-vertical');
      const toolbarRect =
        toolbar instanceof HTMLElement ? toolbar.getBoundingClientRect() : null;

      const sideWidth =
        sideRect.width > 0
          ? sideRect.width
          : toolbarRect && toolbarRect.width > 0
            ? toolbarRect.width
            : 0;

      const isExpandedSidePanel =
        sidePanel.classList.contains('show') || sidePanel.classList.contains('expanded');

      if (sideWidth > 0 && (sideWidth < 260 || (isExpandedSidePanel && win.innerWidth >= 992))) {
        const panelRight = Math.max(
          sideRect.width > 0 ? sideRect.right : 0,
          toolbarRect && toolbarRect.width > 0 ? toolbarRect.right : 0,
        );
        activeRight = Math.max(activeRight, panelRight);
      }
    }
  }

  if (activeRight <= 0) {
    return;
  }

  const coreContainer = doc.querySelector('#core-container');
  let coreAddedPx = 0;
  if (coreContainer instanceof HTMLElement) {
    const coreRect = coreContainer.getBoundingClientRect();
    const existingCssPad = Number.parseFloat(win.getComputedStyle(coreContainer).paddingLeft) || 0;
    if (activeRight > coreRect.left + 1) {
      const neededPad = Math.max(68, Math.ceil(activeRight - coreRect.left + SIDEBAR_GUTTER_PX));
      if (existingCssPad < neededPad) {
        coreAddedPx = neededPad;
        coreContainer.style.setProperty('padding-left', `${coreAddedPx}px`, 'important');
        coreContainer.setAttribute(CLEARANCE_ATTR, String(coreAddedPx));
      } else {
        coreAddedPx = existingCssPad;
      }
    }
  }

  // Guard inner wrappers (#b5-pagewrapper, #page-wrapper, #main-section, #pageHolder, .main-content)
  // if negative margins or detached containers sit underneath the sidebar rail.
  for (const innerSelector of INNER_CLEARANCE_SELECTORS) {
    const inner = doc.querySelector(innerSelector);
    if (
      !(inner instanceof HTMLElement) ||
      inner === coreContainer ||
      (sidePanel instanceof HTMLElement && inner.contains(sidePanel))
    ) {
      continue;
    }
    const innerRect = inner.getBoundingClientRect();
    if (innerRect.width <= 0) {
      continue;
    }
    const effectiveLeft = innerRect.left;
    if (activeRight > effectiveLeft + 1) {
      const innerCssPad = Number.parseFloat(win.getComputedStyle(inner).paddingLeft) || 0;
      const innerNeeded = Math.ceil(activeRight - effectiveLeft + SIDEBAR_GUTTER_PX);
      if (innerCssPad < innerNeeded) {
        inner.style.setProperty('padding-left', `${innerNeeded}px`, 'important');
        inner.setAttribute(CLEARANCE_ATTR, String(innerNeeded));
      }
    }
  }
}
