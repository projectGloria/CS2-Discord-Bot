export const COUNT_MS = 700;

/** Counts from 0 to `end` once the element is on the page. Shows `end` at once if the visitor prefers less motion. */
export function countUp(element: HTMLElement, end: number, format: (n: number) => string, delay = 0): HTMLElement {
  element.textContent = format(end);
  if (end === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return element;
  let start: number | undefined;
  const step = (now: number) => {
    if (!element.isConnected) return;
    if (start === undefined) {
      start = now + delay;
      // Keeps the text around it still while the number gets longer.
      element.style.minWidth = `${element.offsetWidth}px`;
    }
    const progress = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
    element.textContent = format(Math.round(end * (1 - (1 - progress) ** 3)));
    if (progress < 1) requestAnimationFrame(step);
    else element.style.minWidth = '';
  };
  requestAnimationFrame(step);
  return element;
}
