const routes = new Set(['home', 'admission', 'study', 'programs', 'calculator', 'career', 'schedule', 'navigation', 'dates', 'dormitories', 'scholarships', 'process', 'events']);
const category = route => ['programs', 'calculator', 'dates', 'dormitories'].includes(route) ? 'admission'
  : ['schedule', 'navigation', 'scholarships', 'process', 'events'].includes(route) ? 'study' : route;
import { animate } from './motion.js';
export function currentRoute() { return new URL(location.href).searchParams.get('section') || 'home'; }
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const routeDepth = route => route === 'home' ? 0 : ['admission', 'study'].includes(route) ? 1 : 2;
let displayedRoute;
let transition;
let historyPosition = Number.isInteger(history.state?.unibotPosition) ? history.state.unibotPosition : 0;
history.replaceState({ ...history.state, unibotPosition: historyPosition }, '');
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) transition?.cancel();
});

export function navigate(route, push = true) {
  if (!routes.has(route)) route = 'home';
  const changed = displayedRoute !== undefined && displayedRoute !== route;
  const nextPosition = push ? historyPosition + 1 : history.state?.unibotPosition;
  const goingBack = (!push && Number.isInteger(nextPosition) && nextPosition < historyPosition)
    || routeDepth(route) < routeDepth(displayedRoute);
  transition?.cancel();
  const oldTab = document.querySelector('.portal-nav [aria-current=page]');
  const oldRect = oldTab?.getBoundingClientRect();
  const pageName = ['dates', 'dormitories', 'scholarships', 'process', 'events'].includes(route) ? 'article' : route;
  document.querySelectorAll('[data-page]').forEach(page => { page.hidden = page.dataset.page !== pageName; });
  document.querySelectorAll('.portal-nav [data-route]').forEach(button => {
    button.setAttribute('aria-current', button.dataset.route === category(route) ? 'page' : 'false');
  });
  const newTab = document.querySelector('.portal-nav [aria-current=page]');
  if (oldRect && newTab && newTab !== oldTab) {
    const rect = newTab.getBoundingClientRect();
    animate(newTab, [
      { transform: `translateX(${oldRect.left - rect.left}px) scaleX(${oldRect.width / rect.width})`, transformOrigin: 'left center' },
      { transform: 'translateX(0) scaleX(1)', transformOrigin: 'left center' },
    ], { pseudoElement: '::before', duration: 260 });
  }
  if (push && currentRoute() !== route) {
    const url = new URL(location.href); url.searchParams.set('section', route);
    history.pushState({ unibotPosition: nextPosition }, '', url);
  }
  historyPosition = history.state?.unibotPosition ?? historyPosition;
  displayedRoute = route;
  document.title = 'UniBot · Университет под рукой';
  window.dispatchEvent(new CustomEvent('unibot:route', { detail: route }));
  if (window.WebApp?.BackButton) {
    if (route === 'home') window.WebApp.BackButton.hide(); else window.WebApp.BackButton.show();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  const heading = document.querySelector('[data-page]:not([hidden]) h1, [data-page]:not([hidden]) h2');
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  const page = document.querySelector('[data-page]:not([hidden])');
  if (changed && !reducedMotion.matches && page?.animate) {
    transition = page.animate([
      { opacity: 0, transform: `translateX(${goingBack ? -12 : 12}px)` },
      { opacity: 1, transform: 'translateX(0)' },
    ], { duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-route]');
  if (button) navigate(button.dataset.route);
});
window.addEventListener('popstate', () => navigate(currentRoute(), false));
window.addEventListener('load', () => {
  window.WebApp?.ready?.();
  window.WebApp?.BackButton?.onClick?.(() => navigate('home'));
});
