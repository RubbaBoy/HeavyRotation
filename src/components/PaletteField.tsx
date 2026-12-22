// The palette picker of the share images. The share screen and the workout screen use it, and they share the saved choice.
import { SHARE_PALETTES, type SharePalette } from "../../worker/share/palettes";

interface PaletteFieldProps {
  value: SharePalette;
  onChange: (palette: SharePalette) => void;
}

export default function PaletteField({ value, onChange }: PaletteFieldProps) {
  return (
    <fieldset className="share-field">
      <legend className="field-label">Colors</legend>
      <div className="share-swatches">
        {SHARE_PALETTES.map((p) => (
          <label key={p.id} className="share-swatch">
            <input type="radio" name="share-palette" checked={p.id === value.id} onChange={() => onChange(p)} />
            <svg viewBox="0 0 48 48" aria-hidden="true" className="share-swatch__tile">
              <rect width="48" height="48" rx="6" fill={p.ground} />
              {p.plates.slice(0, 3).map((plate, i) => (
                <circle key={i} cx="24" cy="24" r={17 - i * 5} fill={plate.color} stroke="rgb(0 0 0 / 0.28)" strokeWidth="1" />
              ))}
              <circle cx="24" cy="24" r="4" fill={p.hub} stroke="rgb(0 0 0 / 0.28)" strokeWidth="1" />
            </svg>
            <span className="share-swatch__name">{p.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
