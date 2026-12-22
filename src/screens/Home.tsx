// The home screen. It shows a sample stack, then the three setup steps: Hevy, Last.fm, and the choice between the year and the last workout.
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
  /** True if the cache has all workouts of the year. Then the year action opens the Wrapped with no sync. */
  yearReady: boolean;
  onConnectLastfm: (username: string) => void;
  /** Opens the Wrapped of the year. */
  onBuild: () => void;
  /** Opens the images of the last workout. */
  onWorkout: () => void;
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
  const { step, hevyName, lastfmName, error, busy, lastfmWait, yearReady, onConnectLastfm, onBuild, onWorkout, onDisconnect } = props;
  const [username, setUsername] = useState("");
  /** The action that the user started. Its button shows the busy text. */
  const [started, setStarted] = useState<"year" | "workout" | null>(null);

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
      <div className="home__modes">
        <button
          type="button"
          className="bar-button"
          onClick={() => {
            setStarted("year");
            onBuild();
          }}
          disabled={busy}
        >
          {busy && started !== "workout" ? "Starting…" : `${yearReady ? "Open" : "Load"} my ${YEAR}`}
        </button>
        <button
          type="button"
          className="bar-button bar-button--outline"
          onClick={() => {
            setStarted("workout");
            onWorkout();
          }}
          disabled={busy}
        >
          {busy && started === "workout" ? "Starting…" : "My last workout"}
        </button>
      </div>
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
            ? "You need a Hevy account and a Last.fm account that scrobbles your music. Heavy Rotation reads your workouts. It adds an image to a workout only when you select “Add to Hevy”. Unofficial; not affiliated with Hevy."
            : step === "lastfm"
              ? "We read your public scrobbles and keep only the songs played during workouts."
              : `Your ${YEAR} is the full year as a story. Your last workout gives square images for your Hevy post.`}
        </p>
      </footer>
    </main>
  );
}
