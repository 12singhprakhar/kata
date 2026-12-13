import { useEffect, useState } from "react";
export function useStarted(start: string) {
  const deadline = Date.parse(start);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      if (current < deadline)
        timer = window.setTimeout(
          check,
          Math.min(deadline - current, 2147483647),
        );
    }
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [deadline]);
  return now >= deadline;
}
