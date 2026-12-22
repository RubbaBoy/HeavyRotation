// The card picker of the share screen. It has two steps: the user picks a card, and for a PR card, the PRs to show.
import type { CSSProperties } from "react";
import type { RecordKind, ShareCard } from "../api";
import { plateFor } from "../plates";
import { RECORD_TITLE } from "../../worker/share/record-format";

export interface Choice {
  key: string;
  card: ShareCard;
  label: string;
  /** The value and the short lift name of a PR choice. */
  value?: string;
  lift?: string;
  /** The description of the image, for its alt text and the file name. */
  describe: string;
  workout?: number;
  kind?: RecordKind;
  pr?: number;
}

interface PickerProps {
  choices: Choice[];
  value: Choice;
  onChange: (key: string) => void;
}

function Chip({ choice, checked, onChange }: { choice: Choice; checked: boolean; onChange: (key: string) => void }) {
  return (
    <label className="share-chip">
      <input type="radio" name="share-card" checked={checked} onChange={() => onChange(choice.key)} />
      <span>{choice.label}</span>
    </label>
  );
}

/** A small plate in the color of the rank of a PR. */
const Dot = ({ rank }: { rank: number }) => <i className="pick-dot" style={{ "--plate": plateFor(rank).color } as CSSProperties} aria-hidden="true" />;

/**
 * The first step has a chip for each card. Each PR kind has one chip, on a separate line after the other chips.
 * When the user picks a PR kind, the second step shows its tiles under the chips: "All" for the list of the PRs, then one tile for each PR.
 */
export default function SharePicker({ choices, value, onChange }: PickerProps) {
  const kind = value.card === "record" || value.card === "records" ? value.kind : undefined;
  const chipKey = kind ? `records-${kind}` : value.key;
  const cards = choices.filter((c) => c.card !== "record" && c.card !== "records");
  const kinds = choices.filter((c) => c.card === "records");
  const prs = kind ? choices.filter((c) => c.kind === kind) : [];

  return (
    <fieldset className="share-field">
      <legend className="field-label">Card</legend>
      {[cards, kinds].map((line, i) =>
        line.length > 0 ? (
          <div key={i} className="share-chips">
            {line.map((c) => (
              <Chip key={c.key} choice={c} checked={c.key === chipKey} onChange={onChange} />
            ))}
          </div>
        ) : null,
      )}
      {kind && (
        <div className="pick-prs" role="radiogroup" aria-label={`${RECORD_TITLE[kind]} PRs to share`}>
          {prs.map((c) => (
            <label key={c.key} className="pick-pr">
              <input type="radio" name="share-pr" checked={c.key === value.key} onChange={() => onChange(c.key)} />
              <span className="pick-pr__box">
                {c.card === "records" ? (
                  <>
                    <span className="pick-pr__plates" aria-hidden="true">
                      {prs.slice(1).map((p) => (
                        <Dot key={p.key} rank={p.pr ?? 0} />
                      ))}
                    </span>
                    <span className="pick-pr__lift">All</span>
                    <span className="pick-pr__value">{prs.length - 1} PRs</span>
                  </>
                ) : (
                  <>
                    <Dot rank={c.pr ?? 0} />
                    <span className="pick-pr__lift">{c.lift}</span>
                    <span className="pick-pr__value num">{c.value}</span>
                  </>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
