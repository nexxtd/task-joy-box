import * as React from "react";

// Match the phone navigation in index.css, including landscape phones.
const PHONE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 500px) and (max-width: 1023px)';

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(
    () => typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches,
  );

  React.useEffect(() => {
    const query = window.matchMedia(PHONE_QUERY);
    const onChange = () => setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    onChange();
    return () => query.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}
