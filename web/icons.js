const ns = 'http://www.w3.org/2000/svg';

export function icon(name) {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'ui-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `/app/icons.svg#${name}`);
  svg.append(use);
  return svg;
}

export function iconBadge(name, className = 'tile-icon') {
  const span = document.createElement('span');
  span.className = className;
  span.setAttribute('aria-hidden', 'true');
  span.append(icon(name));
  return span;
}

// Preserve labels as text, with decorative SVGs for directional affordances.
export function appendLabel(node, text) {
  for (const part of String(text).split(/([↗←→])/)) {
    const name = { '↗': node.tagName === 'A' ? 'external' : 'arrow-right', '←': 'arrow-left', '→': 'arrow-right' }[part];
    node.append(name ? icon(name) : document.createTextNode(part));
  }
}
