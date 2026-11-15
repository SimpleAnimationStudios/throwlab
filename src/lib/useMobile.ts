import { useEffect, useState } from 'react';

/** Phone layout: portrait phones (≤760 px wide) and phones in landscape (short + coarse pointer). Keep in sync with styles.css. */
export const MOBILE_QUERY = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)';

export function useIsMobile(): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches;
  const [m, setM] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return m;
}
