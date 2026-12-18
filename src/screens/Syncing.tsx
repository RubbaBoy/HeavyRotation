// The sync screen. The stack spins while the Worker gets the workouts and the music.
import type { SyncSnapshot } from "../api";
import PlateStack from "../components/PlateStack";
import { progressText, waitText } from "../sync-text";
import { Countdown } from "../sync-timing";

interface SyncingProps {
  snapshot: SyncSnapshot | null;
  onCancel: () => void;
  onAnswerFit: (proceed: boolean) => void;
}

export default function Syncing({ snapshot, onCancel, onAnswerFit }: SyncingProps) {
  const fitQuestion = snapshot?.status === "waiting_fit";
  const { head, detail } = progressText(snapshot);
  const known = snapshot?.total ? snapshot.done / snapshot.total : null;

  return (
    <main className="screen syncing">
      <h1 className="display display--small">{fitQuestion ? "No music found yet" : head}</h1>

      <PlateStack count={5} motion={fitQuestion ? "none" : "loop"} className="syncing__stack" />

      <div className="syncing__status" role="status" aria-live="polite">
        {fitQuestion ? (
          <>
            <p className="syncing__detail">We found no scrobbles during your last 3 workouts.</p>
            <p className="fine">Maybe you train without music, or Last.fm was not scrobbling. You can still fetch the whole year.</p>
          </>
        ) : snapshot?.wait ? (
          <>
            <p className="syncing__detail">{waitText(snapshot.wait)}</p>
            <p className="fine">
              Continuing in <Countdown until={snapshot.wait.until} />.
            </p>
          </>
        ) : (
          <p className="syncing__detail">{detail}</p>
        )}
        {!fitQuestion && (
          <div
            className={`meter${known === null ? " meter--unknown" : ""}`}
            role="progressbar"
            aria-label="Sync progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={known === null ? undefined : Math.round(known * 100)}
          >
            <span style={{ width: known === null ? undefined : `${Math.max(4, known * 100)}%` }} />
          </div>
        )}
      </div>

      <footer className="syncing__action">
        {fitQuestion ? (
          <>
            <button type="button" className="bar-button" onClick={() => onAnswerFit(true)}>
              Fetch anyway
            </button>
            <button type="button" className="text-button" onClick={() => onAnswerFit(false)}>
              Stop
            </button>
          </>
        ) : (
          <>
            <p className="fine">You can close this page. The sync continues on our server.</p>
            <button type="button" className="text-button" onClick={onCancel}>
              Cancel sync
            </button>
          </>
        )}
      </footer>
    </main>
  );
}
