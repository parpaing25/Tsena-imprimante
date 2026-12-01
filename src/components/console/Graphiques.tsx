import { useState } from "react";

/**
 * Graphiques de la console (01/12/2026), sans bibliothèque : une seule série par graphique,
 * donc une seule teinte (le bleu Tsena). Barres fines arrondies du côté de la valeur,
 * posées sur la ligne de base, 2 px d'écart ; infobulle au survol ET au clavier ; chaque
 * graphique a sa table de données pour les lecteurs d'écran. Les textes restent dans les
 * couleurs de texte, jamais dans celle des barres.
 */

export interface Point {
  cle: string;
  libelle: string;       // sous la barre (peut être vide pour alléger l'axe)
  valeur: number;
  details: string[];     // lignes de l'infobulle
}

export function BarresVerticales({ points, titre, unite, hauteur = 168 }: { points: Point[]; titre: string; unite: string; hauteur?: number }) {
  const [actif, setActif] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.valeur));
  const graduation = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const vide = points.every((p) => p.valeur === 0);
  return (
    <figure className="relative">
      <figcaption className="sr-only">{titre}</figcaption>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between text-[11px] text-muted-foreground tabular-nums text-right w-7 shrink-0" style={{ height: hauteur }} aria-hidden="true">
          <span>{graduation}</span>
          <span>{Math.round(graduation / 2)}</span>
          <span>0</span>
        </div>
        <div className="relative flex-1 min-w-0">
          {/* grille récessive : trois traits */}
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-border" aria-hidden="true" />
          <div className="absolute inset-x-0 border-t border-dashed border-border" style={{ top: hauteur / 2 }} aria-hidden="true" />
          <div className="relative flex items-end gap-[2px] border-b border-foreground/30" style={{ height: hauteur }} onMouseLeave={() => setActif(null)}>
            {points.map((p, i) => (
              <div
                key={p.cle}
                className="relative flex-1 h-full flex items-end justify-center cursor-default outline-none focus-visible:bg-primary/5"
                onMouseEnter={() => setActif(i)}
                onFocus={() => setActif(i)}
                onBlur={() => setActif(null)}
                tabIndex={0}
                aria-label={p.details.join(", ")}
              >
                <div
                  className={`w-full max-w-[28px] rounded-t-[4px] ${actif === i ? "bg-primary" : "bg-primary/75"}`}
                  style={{ height: p.valeur > 0 ? `max(2px, ${(p.valeur / graduation) * 100}%)` : 0 }}
                />
                {actif === i && (
                  <div
                    role="tooltip"
                    className={`absolute bottom-full mb-2 z-10 whitespace-nowrap rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md ${i < points.length / 2 ? "left-0" : "right-0"}`}
                  >
                    {p.details.map((d, k) => (
                      <p key={k} className={k === 0 ? "font-semibold text-foreground" : "text-muted-foreground tabular-nums"}>{d}</p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-[2px] mt-1" aria-hidden="true">
            {points.map((p) => (
              <span key={p.cle} className="flex-1 text-center text-[10px] text-muted-foreground tabular-nums overflow-visible whitespace-nowrap">{p.libelle}</span>
            ))}
          </div>
          {vide && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Aucune {unite} sur la période</p>}
        </div>
      </div>
      <table className="sr-only">
        <caption>{titre}</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.cle}><th scope="row">{p.details[0]}</th><td>{p.valeur} {unite}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export interface Ligne {
  cle: string;
  libelle: string;
  valeur: number;
  note?: string;   // à droite du nombre (part en %, etc.)
}

/** Liste classée : libellé, barre horizontale proportionnelle, nombre. */
export function ListeClassee({ lignes, vide = "Rien sur la période", max }: { lignes: Ligne[]; vide?: string; max?: number }) {
  if (!lignes.length) return <p className="text-sm text-muted-foreground py-2">{vide}</p>;
  const plafond = Math.max(1, max ?? Math.max(...lignes.map((l) => l.valeur)));
  return (
    <ul className="space-y-2.5">
      {lignes.map((l) => (
        <li key={l.cle} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-foreground" title={l.libelle}>{l.libelle}</span>
            <span className="shrink-0 tabular-nums font-semibold text-foreground">
              {l.valeur}
              {l.note && <span className="ml-1.5 font-normal text-muted-foreground">{l.note}</span>}
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-secondary" aria-hidden="true">
            <div className="h-full rounded-full bg-primary/75" style={{ width: `${l.valeur > 0 ? Math.max(1.5, (l.valeur / plafond) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
