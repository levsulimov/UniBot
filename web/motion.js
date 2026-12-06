export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const running = new Set();
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) for (const cancel of [...running]) cancel();
});
export function animate(node, frames, options = {}) {
  if (!node || reducedMotion.matches || !node.animate) return;
  const animation = node.animate(frames, { duration: 240, easing: 'cubic-bezier(.22,1,.36,1)', ...options });
  const cancel = () => animation.cancel();
  running.add(cancel);
  animation.finished.catch(() => {}).finally(() => running.delete(cancel));
  return animation;
}
export function reveal(nodes) {
  [...nodes].slice(0, 16).forEach((node, index) => animate(node,
    [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
    { delay: Math.min(index * 30, 180), fill: 'backwards' }));
}
export function skeleton(label, count = 3) {
  const box = document.createElement('div'); box.className = 'loading-skeleton';
  const status = document.createElement('p');
  status.className = 'hint'; status.textContent = label; status.setAttribute('role', 'status'); box.append(status);
  for (let i = 0; i < count; i++) {
    const card = document.createElement('div'); card.className = 'skeleton-card'; card.setAttribute('aria-hidden', 'true');
    for (let j = 0; j < 3; j++) card.append(document.createElement('span'));
    box.append(card);
  }
  return box;
}
export function tween(from, to, update, duration = 300) {
  if (reducedMotion.matches) { update(to); return () => {}; }
  let frame, start;
  const stop = () => { cancelAnimationFrame(frame); running.delete(finish); };
  const finish = () => { stop(); update(to); };
  const tick = time => {
    start ??= time;
    const t = Math.min((time - start) / duration, 1), eased = 1 - (1 - t) ** 3;
    update(from + (to - from) * eased);
    if (t < 1) frame = requestAnimationFrame(tick); else running.delete(finish);
  };
  running.add(finish); frame = requestAnimationFrame(tick);
  return stop;
}
