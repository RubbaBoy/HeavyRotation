// Small components that count down to a time.
import { useEffect, useState } from "react";
import { HEVY_LOGIN_URL } from "./api";

function formatSeconds(total: number) {
  const s = Math.max(0, Math.ceil(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Shows the time left until `until` (Unix milliseconds), and updates each second. */
export function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return <span className="num">{formatSeconds((until - now) / 1000)}</span>;
}

/** After a "busy" redirect, counts down, then opens the Hevy sign-in again. */
export function BusyRetry({ retryAfter, text }: { retryAfter: number; text: string }) {
  const [until] = useState(() => Date.now() + retryAfter * 1000);
  useEffect(() => {
    const id = setTimeout(() => window.location.assign(HEVY_LOGIN_URL), until - Date.now());
    return () => clearTimeout(id);
  }, [until]);
  return (
    <p className="status-line status-line--wait" role="status">
      {text} Continuing to Hevy in <Countdown until={until} />.
    </p>
  );
}
