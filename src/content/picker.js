(() => {
  // Prevent multiple simultaneous picker instances on the same tab
  if (window.__adsDndPickerActive) return;
  window.__adsDndPickerActive = true;

  const overlay = document.createElement('div');
  overlay.style.cssText = [
    'position: fixed',
    'pointer-events: none',
    'z-index: 2147483646',
    'background: rgba(16, 185, 129, 0.22)',
    'border: 2px solid #10b981',
    'border-radius: 3px',
    'transition: all 40ms ease-out',
    'display: none'
  ].join(';');

  const banner = document.createElement('div');
  banner.style.cssText = [
    'position: fixed',
    'top: 12px',
    'left: 50%',
    'transform: translateX(-50%)',
    'z-index: 2147483647',
    'background: #111827',
    'color: #f9fafb',
    'padding: 8px 14px',
    'border-radius: 8px',
    'border: 1px solid #374151',
    'font: 500 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'box-shadow: 0 8px 24px rgba(0,0,0,0.35)',
    'pointer-events: none'
  ].join(';');
  banner.textContent = 'AdsDND Picker: Click an element to hide it • Press Esc to cancel';

  document.documentElement.appendChild(overlay);
  document.documentElement.appendChild(banner);

  let currentEl = null;

  function escapeCss(str) {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(str);
    }
    return String(str).replace(/([^a-zA-Z0-9_-])/g, '\\$1');
  }

  function buildSelector(el) {
    if (!(el instanceof Element)) return null;
    if (el.id && !/^\d/.test(el.id) && el.id.length < 80) {
      return `#${escapeCss(el.id)}`;
    }

    const parts = [];
    let node = el;
    let depth = 0;

    while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.body && node !== document.documentElement && depth < 4) {
      let part = node.tagName.toLowerCase();
      if (node.id && node.id.length < 80) {
        parts.unshift(`#${escapeCss(node.id)}`);
        break;
      }

      const classes = Array.from(node.classList)
        .filter((c) => c && c.length < 40 && !/^(is-|js-|active|hover|focus)/.test(c))
        .slice(0, 2);
      if (classes.length > 0) {
        part += classes.map((c) => `.${escapeCss(c)}`).join('');
      } else if (node.parentElement) {
        const siblings = Array.from(node.parentElement.children).filter((s) => s.tagName === node.tagName);
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
        }
      }

      parts.unshift(part);
      node = node.parentElement;
      depth += 1;

      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) {
          return candidate;
        }
      } catch {
        break;
      }
    }

    return parts.join(' > ') || null;
  }

  function cleanup() {
    window.__adsDndPickerActive = false;
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    overlay.remove();
    banner.remove();
  }

  function onMouseMove(e) {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target === document.body || target === document.documentElement) {
      overlay.style.display = 'none';
      currentEl = null;
      return;
    }
    currentEl = target;
    const rect = target.getBoundingClientRect();
    overlay.style.display = 'block';
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
  }

  function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = currentEl || e.target;
    const selector = buildSelector(target);
    cleanup();

    if (selector && target instanceof Element) {
      if (target.style && typeof target.style.setProperty === 'function') {
        target.style.setProperty('display', 'none', 'important');
      }
      try {
        (globalThis.browser ?? globalThis.chrome).runtime.sendMessage({
          type: 'ADD_CUSTOM_SELECTOR',
          hostname: location.hostname,
          selector
        });
      } catch {
        // Ignore context invalidation after extension reload
      }
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  }

  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
})();
