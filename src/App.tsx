// Placeholder UI for the Hevy and Last.fm connection flow.
import { useEffect, useState, type FormEvent } from "react";
import {
  ApiRequestError,
  getHevyMe,
  getLastfmUser,
  HEVY_CALLBACK_ERRORS,
  HEVY_LOGIN_URL,
  logoutHevy,
  type HevyMeResponse,
  type LastfmUserResponse,
} from "./api";

const HEVY_API_KEY = "hevyApiKey"; // sessionStorage, fallback only. The browser clears it when the tab closes.
const LASTFM_USERNAME = "lastfmUsername"; // localStorage. The username is not sensitive.

type Status<T> = { state: "idle" } | { state: "loading" } | { state: "ok"; data: T } | { state: "error"; message: string };

const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/** Reads `?hevy_error=` from the OAuth callback redirect, then removes it from the URL. */
function takeCallbackError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("hevy_error");
  if (!code) return null;
  url.searchParams.delete("hevy_error");
  window.history.replaceState(null, "", url);
  return HEVY_CALLBACK_ERRORS[code] ?? HEVY_CALLBACK_ERRORS.oauth_error;
}

// Read the parameter one time, when the module loads. StrictMode runs state initializers two times.
const initialHevyError = takeCallbackError();

function HevyCard() {
  const [status, setStatus] = useState<Status<HevyMeResponse>>(() =>
    initialHevyError ? { state: "error", message: initialHevyError } : { state: "loading" },
  );
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");

  // On load, look for an OAuth session cookie or a saved fallback API key.
  useEffect(() => {
    let cancelled = false;
    const savedKey = sessionStorage.getItem(HEVY_API_KEY) ?? undefined;
    getHevyMe(savedKey).then(
      (data) => !cancelled && setStatus({ state: "ok", data }),
      (err) => {
        if (cancelled) return;
        if (savedKey) sessionStorage.removeItem(HEVY_API_KEY);
        const notConnected = err instanceof ApiRequestError && err.code === "not_connected";
        setStatus((prev) =>
          prev.state === "error" ? prev : notConnected ? { state: "idle" } : { state: "error", message: message(err) },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function connectWithKey(e: FormEvent) {
    e.preventDefault();
    const key = apiKey.trim();
    if (!key) return;
    setStatus({ state: "loading" });
    try {
      const data = await getHevyMe(key);
      sessionStorage.setItem(HEVY_API_KEY, key);
      setApiKey("");
      setStatus({ state: "ok", data });
    } catch (err) {
      setStatus({ state: "error", message: message(err) });
    }
  }

  async function disconnect() {
    sessionStorage.removeItem(HEVY_API_KEY);
    await logoutHevy().catch(() => {});
    setStatus({ state: "idle" });
  }

  return (
    <section className="card">
      <h2>Hevy</h2>
      {status.state === "ok" ? (
        <>
          <p className="hello">Hello {status.data.username}</p>
          <p className="help">Connected via {status.data.authMethod === "oauth" ? "Hevy sign-in" : "personal API key"}.</p>
          <button type="button" onClick={disconnect}>
            Disconnect
          </button>
        </>
      ) : status.state === "loading" ? (
        <p className="help">Checking connection…</p>
      ) : (
        <div className="stack">
          <a className="button" href={HEVY_LOGIN_URL}>
            Connect with Hevy
          </a>
          {status.state === "error" && <p className="error">{status.message}</p>}
          <p className="help">We read your workouts to match them with your music. Nothing is stored on our server.</p>
          {showKeyForm ? (
            <form onSubmit={connectWithKey}>
              <label>
                Personal API key (Hevy Pro)
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Paste your API key"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button type="submit" disabled={!apiKey.trim()}>
                Connect with key
              </button>
              <p className="help">
                Create one at{" "}
                <a href="https://developers.hevy.com/api-key" target="_blank" rel="noreferrer">
                  developers.hevy.com/api-key
                </a>
                .
              </p>
            </form>
          ) : (
            <button type="button" className="link" onClick={() => setShowKeyForm(true)}>
              Use a personal API key instead
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function LastfmCard() {
  const [status, setStatus] = useState<Status<LastfmUserResponse>>(() =>
    localStorage.getItem(LASTFM_USERNAME) ? { state: "loading" } : { state: "idle" },
  );
  const [username, setUsername] = useState("");

  async function lookup(name: string) {
    try {
      const data = await getLastfmUser(name);
      localStorage.setItem(LASTFM_USERNAME, name);
      setStatus({ state: "ok", data });
    } catch (err) {
      localStorage.removeItem(LASTFM_USERNAME);
      setStatus({ state: "error", message: message(err) });
    }
  }

  useEffect(() => {
    const saved = localStorage.getItem(LASTFM_USERNAME);
    if (saved) void lookup(saved);
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim()) return;
    setStatus({ state: "loading" });
    void lookup(username.trim());
  }

  function disconnect() {
    localStorage.removeItem(LASTFM_USERNAME);
    setStatus({ state: "idle" });
  }

  return (
    <section className="card">
      <h2>Last.fm</h2>
      {status.state === "ok" ? (
        <>
          <p className="hello">Hello {status.data.username}</p>
          <button type="button" onClick={disconnect}>
            Disconnect
          </button>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            Last.fm username
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="username"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" disabled={status.state === "loading" || !username.trim()}>
            {status.state === "loading" ? "Connecting…" : "Connect"}
          </button>
          {status.state === "error" && <p className="error">{status.message}</p>}
          <p className="help">Your public Last.fm profile and scrobbles.</p>
        </form>
      )}
    </section>
  );
}

export default function App() {
  return (
    <main>
      <h1>Heavy Rotation</h1>
      <p className="sub">Connect your Hevy account and the Last.fm account you scrobble to.</p>
      <HevyCard />
      <LastfmCard />
    </main>
  );
}
