// A display heading for a name. The heading keeps the name on one line and makes the text smaller until it fits.
// When the text must go below MIN_SIZE to fit, the name wraps between words at the CSS size.
import { useLayoutEffect, useRef } from "react";

/** The smallest font size in pixels for a one-line name. */
const MIN_SIZE = 30;

export default function FitName({ name, className }: { name: string; className: string }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.parentElement) return;
    const fit = () => {
      el.style.fontSize = "";
      el.style.whiteSpace = "nowrap";
      const ratio = el.clientWidth / el.scrollWidth;
      if (ratio >= 1) return;
      const size = parseFloat(getComputedStyle(el).fontSize) * ratio;
      if (size >= MIN_SIZE) el.style.fontSize = `${size}px`;
      else el.style.whiteSpace = "";
    };
    fit();
    // Measure again when the web font loads and when the card changes width.
    void document.fonts.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, [name]);

  return (
    <h2 ref={ref} className={className}>
      {name}
    </h2>
  );
}
