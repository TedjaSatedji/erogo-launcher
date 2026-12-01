import { useState } from "react";
import type { Game } from "../types";

/**
 * Route checklist. Fully manual: VNDB's guess only ever appends names, so a
 * ticked route is never lost or reset. Writes the whole list on every change.
 */
export function RouteList({ game, onChanged }: { game: Game; onChanged: () => void }) {
  const routes = game.routes ?? [];
  const [draft, setDraft] = useState("");
  const [guess, setGuess] = useState<"idle" | "busy" | "none">("idle");
  const done = routes.filter((r) => r.done).length;

  const save = (next: { name: string; done: boolean }[]) =>
    window.launcher.setRoutes(game.id, next).then(onChanged);

  const add = () => {
    const name = draft.trim();
    if (!name) return;
    if (routes.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      setDraft("");
      return;
    }
    void save([...routes, { name, done: false }]);
    setDraft("");
  };

  const guessRoutes = async () => {
    setGuess("busy");
    const res = await window.launcher.guessRoutes(game.id);
    setGuess(res.found === 0 ? "none" : "idle");
    onChanged();
  };

  return (
    <div className="detail-file">
      <div className="route-head">
        <label>Routes</label>
        {routes.length > 0 && (
          <small>
            {done}/{routes.length} done
          </small>
        )}
      </div>
      <div className="route-list">

      {routes.map((r, i) => (
        <label className="route-row" key={`${r.name}-${i}`}>
          <input
            type="checkbox"
            checked={r.done}
            onChange={(e) =>
              void save(routes.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))
            }
          />
          <span className={r.done ? "route-name done" : "route-name"}>{r.name}</span>
          <button
            className="route-del"
            title="Remove route"
            onClick={() => void save(routes.filter((_, j) => j !== i))}
          >
            {"\u00d7"}
          </button>
        </label>
      ))}

      <div className="route-add">
        <input
          value={draft}
          placeholder={"Add a route\u2026"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <button className="btn tiny" onClick={add} disabled={!draft.trim()}>
          +
        </button>
      </div>

      {game.vndbId && (
        <button className="btn tiny route-guess" onClick={guessRoutes} disabled={guess === "busy"}>
          {guess === "busy" ? "Looking\u2026" : "Guess from VNDB"}
        </button>
      )}
      {guess === "none" && (
        <small className="route-note">VNDB had no route names for this one.</small>
      )}
      </div>
    </div>
  );
}
