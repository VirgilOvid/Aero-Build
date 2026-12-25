// Activities on Intervals.icu from before the days that Aero always loads. The calendar
// asks for them when it gets there.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./services.mjs";
import { missing } from "./totals.mjs";

const NONE = { since: "", list: [] };

/** `since` is the first day of what is loaded, or empty. */
export function useOlder(apiKey, since) {
  const [older, setOlder] = useState(NONE);
  const request = useRef(null);
  const first = older.since || since;
  useEffect(() => {
    setOlder(NONE);
    return () => request.current?.abort();
  }, [apiKey]);
  const reach = useCallback(
    async (from) => {
      const days = missing(from, first);
      if (!apiKey || !days) return;
      request.current?.abort();
      const now = (request.current = new AbortController());
      try {
        const list = await api("activities", { key: apiKey, ...days }, now.signal);
        if (request.current === now) setOlder((old) => ({ since: from, list: [...old.list, ...list] }));
      } catch {} // The month shows what there is, without a total.
    },
    [apiKey, first],
  );
  return { older: older.list, since: first, reach };
}
