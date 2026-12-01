import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, dateHeure, ErreurAdmin, poserMarque, type Appareil } from "@/lib/admin";

/** Navigateurs reconnus : les voir, et en oublier un (celui-ci compris). */
const Appareils = () => {
  const [liste, setListe] = useState<Appareil[] | null>(null);
  const [erreur, setErreur] = useState("");
  const [aConfirmer, setAConfirmer] = useState("");

  const charger = useCallback(async () => {
    try {
      setListe((await api.appareils()).appareils);
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    }
  }, []);
  useEffect(() => {
    charger();
  }, [charger]);

  const oublier = async (a: Appareil) => {
    try {
      await api.retirerAppareil(a.id);
      if (a.courant) {
        poserMarque(false);
        window.location.assign("/");
        return;
      }
      setAConfirmer("");
      charger();
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-muted-foreground">
        Ces navigateurs ouvrent la console et voient le bandeau sur le site. Pour en ajouter un, double-cliquez sur
        « Tsena - Console admin » sur le Bureau du PC : le navigateur qui s'ouvre est reconnu pour un an. Un nouveau navigateur
        reconnu est aussi annoncé sur Telegram.
      </p>
      {erreur && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">{erreur}</p>}
      <ul className="space-y-3">
        {(liste ?? []).map((a) => (
          <li key={a.id} className="rounded-lg border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">
                {a.nom}
                {a.courant && <span className="ml-2 rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Ce navigateur</span>}
              </p>
              <p className="text-xs text-muted-foreground">Reconnu le {dateHeure(a.cree_le)} · vu le {dateHeure(a.derniere_vue || a.cree_le)}</p>
              <p className="text-xs text-muted-foreground truncate max-w-[520px]" title={a.navigateur}>{a.navigateur}</p>
            </div>
            {aConfirmer === a.id ? (
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" className="h-10" onClick={() => setAConfirmer("")}>Garder</Button>
                <Button variant="destructive" size="sm" className="h-10" onClick={() => oublier(a)}>Oublier{a.courant ? " ce navigateur" : ""}</Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" className="h-10" onClick={() => setAConfirmer(a.id)}>Oublier</Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default Appareils;
