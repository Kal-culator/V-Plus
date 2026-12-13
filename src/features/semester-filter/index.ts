/**
 * Hides semester options older than the student's join year
 * (year taken from the registration number, e.g. 25BCE7885 -> 2025).
 */
const replacingSelects = new WeakSet<HTMLSelectElement>();

function joinYear(doc: Document): number | null {
  const sources = [
    (
      doc.querySelector(
        'input#authorizedID, input[name="authorizedID"]',
      ) as HTMLInputElement | null
    )?.value,
    doc.querySelector('#vtopHeader')?.textContent,
  ];
  for (const text of sources) {
    const m = text?.match(/\b(\d{2})[A-Z]{3}\d{3,5}\b/i);
    if (m) {
      return 2000 + Number(m[1]);
    }
  }
  return null;
}

function optionYear(opt: HTMLOptionElement): number | null {
  const m = opt.text.match(/\b(20\d{2})\b/) ?? opt.value.match(/(20\d{2})/);
  return m ? Number(m[1]) : null;
}

export function filterSemesterSelect(
  select: HTMLSelectElement,
  minYear: number,
): void {
  const options = [...select.options];
  const looksLikeSemester =
    options.filter((o) => /sem/i.test(o.text) && optionYear(o) !== null).length >=
    3;
  if (!looksLikeSemester) {
    return;
  }
  for (const opt of options) {
    const year = optionYear(opt);
    const hide = year !== null && year < minYear;
    opt.hidden = hide;
    opt.style.display = hide ? 'none' : '';
  }
  const current = select.selectedOptions[0];
  if (current?.hidden) {
    const first = options.find((o) => !o.hidden && o.value !== '');
    if (first && !replacingSelects.has(select)) {
      replacingSelects.add(select);
      try {
        select.value = first.value;
        first.selected = true;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      } finally {
        replacingSelects.delete(select);
      }
    }
  }
}

/** Hide semester dropdown options predating the student's admission year on a Document. */
export function applySemesterFilter(doc: Document = document): void {
  const year = joinYear(doc);
  if (!year) {
    return;
  }
  for (const select of doc.querySelectorAll('select')) {
    filterSemesterSelect(select, year);
  }
}

/**
 * Observe DOM updates to filter out pre-admission semester options cleanly
 * and return a cleanup callback for content-script invalidation.
 */
export function startSemesterFilter(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (!doc) {
    return () => {};
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  let timer: number | undefined;

  const schedule = () => {
    win?.clearTimeout(timer);
    if (win) {
      timer = win.setTimeout(() => applySemesterFilter(doc), 60);
    } else {
      applySemesterFilter(doc);
    }
  };

  schedule();
  const observer =
    typeof MutationObserver !== 'undefined' && doc.body
      ? new MutationObserver(schedule)
      : null;
  if (observer && doc.body) {
    observer.observe(doc.body, { childList: true, subtree: true });
  }

  return () => {
    if (timer !== undefined) {
      win?.clearTimeout(timer);
    }
    observer?.disconnect();
  };
}
