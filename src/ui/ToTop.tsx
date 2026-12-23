/**
 * The button that goes back to the top of a long page.
 * @module
 */
import { useEffect, useState } from 'react';
import { Icon } from './common';

/** Shown once the page has moved by more than a screen. */
export function ToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const look = () => setShow(scrollY > innerHeight);
    look();
    addEventListener('scroll', look, { passive: true });
    addEventListener('resize', look);
    return () => {
      removeEventListener('scroll', look);
      removeEventListener('resize', look);
    };
  }, []);
  if (!show) return null;
  return (
    <button
      className="totop"
      aria-label="Back to top"
      onClick={() => {
        // The button goes away, so the focus moves to where the reader is now.
        document.getElementById('main')?.focus({ preventScroll: true });
        scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }}
    >
      <Icon n="up" size={22} />
    </button>
  );
}
