// The home screen. It shows a sample stack, then the three setup steps: Hevy, Last.fm, and the sync.
import { useState, type FormEvent, type ReactNode } from "react";
import { HEVY_LOGIN_URL, type WaitInfo } from "../api";
import PlateStack from "../components/PlateStack";
import { plateFor, YEAR } from "../plates";
import { initialHevyError } from "../sync-text";
import { BusyRetry, Countdown } from "../sync-timing";

export type SetupStep = "hevy" | "lastfm" | "build";

const SAMPLE_GENRES = ["Metal", "Hip-hop", "Punk", "House"];

interface HomeProps {
  step: SetupStep;
  hevyName: string | null;
  lastfmName: string | null;
  /** An error to show above the action of the current step. */
  error: string | null;
  busy: boolean;
  lastfmWait: WaitInfo | null;
  onConnectLastfm: (username: string) => void;
  onBuild: () => void;
  onDisconnect: () => void;
}

const STEPS: { id: SetupStep; label: string }[] = [
  { id: "hevy", label: "Hevy" },
  { id: "lastfm", label: "Last.fm" },
  { id: "build", label: "Build" },
];

function Steps({ step }: { step: SetupStep }) {
  const current = STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="steps" aria-label="Setup">
      {STEPS.map((s, i) => (
        <li key={s.id} className={i < current ? "is-done" : i === current ? "is-current" : ""} aria-current={i === current ? "step" : undefined}>
          <span className="steps__plate" style={{ background: plateFor(i).color }} aria-hidden="true" />
          {s.label}
          {i < current && <span className="visually-hidden"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

export default function Home(props: HomeProps) {
  const { step, hevyName, lastfmName, error, busy, lastfmWait, onConnectLastfm, onBuild, onDisconnect } = props;
  const [username, setUsername] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const name = username.trim();
    if (name) onConnectLastfm(name);
  }

  let action: ReactNode;
  if (step === "hevy") {
    action = initialHevyError?.retryAfter ? (
      <BusyRetry retryAfter={initialHevyError.retryAfter} text={initialHevyError.message} />
    ) : (
      <a className="bar-button" href={HEVY_LOGIN_URL}>
        Connect with Hevy
      </a>
    );
  } else if (step === "lastfm") {
    action = (
      <form className="lastfm-form" onSubmit={submit}>
        <label htmlFor="lastfm-user" className="field-label">
          Your Last.fm username
        </label>
        <div className="lastfm-form__row">
          <input
            id="lastfm-user"
            className="field"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="username"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            disabled={busy}
          />
          <button type="submit" className="bar-button bar-button--compact" disabled={busy || !username.trim()}>
            {busy ? "Checking…" : "Add"}
          </button>
        </div>
        {lastfmWait && (
          <p className="status-line status-line--wait" role="status">
            Last.fm is busy. Trying again in <Countdown until={lastfmWait.until} />.
          </p>
        )}
      </form>
    );
  } else {
    action = (
      <button type="button" className="bar-button" onClick={onBuild} disabled={busy}>
        {busy ? "Starting…" : `Load my ${YEAR}`}
      </button>
    );
  }

  return (
    <main className="screen home">
      <header className="home__head">
        <h1 className="display">
          Heavy
          <br />
          Rotation
        </h1>
        {step === "hevy" ? (
          <span className="tag">Sample</span>
        ) : (
          <button type="button" className="text-button" onClick={onDisconnect}>
            Disconnect
          </button>
        )}
      </header>

      <p className="home__lede">The music you trained to this year, plate by plate.</p>

      <PlateStack
        count={4}
        className="home__stack"
        label="A sample stack of four plates: red, blue, yellow, and green."
        rimText="COMPETITION PLATES · CALIBRATED FOR GYM MUSIC · "
      />

      <ul className="legend home__legend" aria-label="Sample genres">
        {SAMPLE_GENRES.map((g, i) => (
          <li key={g}>
            <span className="legend__chip" style={{ background: plateFor(i).color }} aria-hidden="true" />
            <span className="legend__kg">
              {plateFor(i).name} {plateFor(i).kg}
            </span>
            {g}
          </li>
        ))}
      </ul>

      <footer className="home__action">
        <Steps step={step} />
        {(hevyName || lastfmName) && (
          <p className="who">
            {hevyName && <>Hevy: {hevyName}</>}
            {hevyName && lastfmName && " · "}
            {lastfmName && <>Last.fm: {lastfmName}</>}
          </p>
        )}
        {error && (
          <p className="status-line status-line--error" role="alert">
            {error}
          </p>
        )}
        {action}
        <p className="fine">
          {step === "hevy"
            ? "You need a Hevy account and a Last.fm account that scrobbles your music. Unofficial; not affiliated with Hevy."
            : step === "lastfm"
              ? "We read your public scrobbles and keep only the songs played during workouts."
              : "This runs on our server. You can close the page and come back."}
        </p>
      </footer>
    </main>
  );
}
