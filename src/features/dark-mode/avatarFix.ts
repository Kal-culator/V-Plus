const AVATAR_ATTR = 'data-vh-avatar';

export function tagAvatar(doc: Document = document): void {
  const nav = doc.querySelector('nav#vtopHeader');
  if (!nav || nav.querySelector(`img[${AVATAR_ATTR}]`)) {
    return;
  }
  const direct = nav.querySelector('img[src*="/vtop/users/image/"]');
  if (direct) {
    direct.setAttribute(AVATAR_ATTR, 'true');
    return;
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const halfWidth = (win?.innerWidth ?? 0) / 2;
  for (const img of nav.querySelectorAll('img')) {
    const r = img.getBoundingClientRect();
    if (r.width >= 20 && r.left > halfWidth) {
      img.setAttribute(AVATAR_ATTR, 'true');
      return;
    }
  }
}

/**
 * Tag the student profile photo in #vtopHeader cleanly across lazy loads,
 * resizes, and AJAX header swaps, returning a cleanup callback for invalidation.
 */
export function startAvatarFix(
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
      timer = win.setTimeout(() => tagAvatar(doc), 80);
    } else {
      tagAvatar(doc);
    }
  };

  schedule();
  win?.addEventListener('load', schedule);
  win?.addEventListener('resize', schedule);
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
    win?.removeEventListener('load', schedule);
    win?.removeEventListener('resize', schedule);
    observer?.disconnect();
  };
}
