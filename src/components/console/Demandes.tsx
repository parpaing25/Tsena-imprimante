import { useCallback, useEffect, useState } from "react";
import { Check, FileText, Mail, MessageCircle, Phone, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ariary, dateHeure, ErreurAdmin, type Demande } from "@/lib/admin";
import { telephoneInternational } from "@/lib/facture";

const TYPES: Record<string, string> = { devis: "Devis", commande: "Commande", contact: "Message" };

/**
 * Demandes reçues par le site (devis, commandes, messages), coordonnées comprises : ce volet
 * n'existe que pour le navigateur reconnu, le serveur refuse tout autre appel.
 */
const Demandes = ({ onFacturer, onCompte }: { onFacturer: (d: Demande) => void; onCompte: (n: number) => void }) => {
  const [demandes, setDemandes] = useState<Demande[] | null>(null);
  const [erreur, setErreur] = useState("");
  const [toutes, setToutes] = useState(false);
  const [enCours, setEnCours] = useState("");

  const charger = useCallback(async () => {
    try {
      const r = await api.demandes(180);
      setDemandes(r.demandes);
      setErreur("");
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const aTraiter = (demandes ?? []).filter((d) => !d.traite);
  useEffect(() => {
    if (demandes) onCompte(aTraiter.length);
  }, [demandes, aTraiter.length, onCompte]);

  const marquer = async (d: Demande, traite: boolean) => {
    setEnCours(d.id);
    try {
      await api.marquerDemande(d.id, traite);
      setDemandes((liste) => (liste ?? []).map((x) => (x.id === d.id ? { ...x, traite } : x)));
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    } finally {
      setEnCours("");
    }
  };

  const visibles = toutes ? demandes ?? [] : aTraiter;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border bg-card p-1" role="group" aria-label="Filtre">
          <button type="button" aria-pressed={!toutes} onClick={() => setToutes(false)} className={`h-9 rounded px-3 text-sm font-medium ${!toutes ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}>
            À traiter ({aTraiter.length})
          </button>
          <button type="button" aria-pressed={toutes} onClick={() => setToutes(true)} className={`h-9 rounded px-3 text-sm font-medium ${toutes ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}>
            Toutes ({demandes?.length ?? 0})
          </button>
        </div>
        <p className="text-xs text-muted-foreground">Les 180 derniers jours. Une demande ne se supprime pas : elle se marque traitée.</p>
      </div>

      {erreur && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">{erreur}</p>}
      {!demandes && !erreur && <div className="h-32 rounded-lg border bg-card animate-pulse motion-reduce:animate-none" />}
      {demandes && visibles.length === 0 && (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {toutes ? "Aucune demande reçue sur les 180 derniers jours." : "Rien à traiter. Toutes les demandes ont été vues."}
        </p>
      )}

      <ul className="space-y-3">
        {visibles.map((d) => {
          const intl = telephoneInternational(d.telephone);
          return (
            <li key={d.id} className={`rounded-lg border bg-card p-4 sm:p-5 ${d.traite ? "opacity-75" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    <span className="mr-2 inline-block rounded bg-secondary px-2 py-0.5 font-semibold text-foreground">{TYPES[d.type] ?? d.type}</span>
                    {dateHeure(d.recu_le)} · {d.id}
                    {d.traite && <span className="ml-2 font-medium text-success">Traitée</span>}
                  </p>
                  <p className="mt-1.5 text-lg font-semibold text-foreground">{d.nom}</p>
                  {(d.entreprise || d.region) && <p className="text-sm text-muted-foreground">{[d.entreprise, d.region].filter(Boolean).join(" · ")}</p>}
                </div>
                {d.total > 0 && <p className="text-lg font-bold tabular-nums text-foreground">{ariary(d.total)}</p>}
              </div>

              {d.produits.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {d.produits.map((p, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span className="min-w-0">{p.quantite} × {p.nom}{p.option ? ` (${p.option})` : ""}</span>
                      <span className="tabular-nums text-muted-foreground shrink-0">{ariary(p.prix)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {d.livraison && <p className="mt-2 text-sm text-muted-foreground">Livraison : {d.livraison}</p>}
              {d.sujet && <p className="mt-2 text-sm font-medium">{d.sujet}</p>}
              {d.message && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/90">{d.message}</p>}
              {d.factures.length > 0 && <p className="mt-2 text-sm text-success font-medium">Facturée : {d.factures.join(", ")}</p>}

              <div className="mt-4 flex flex-wrap gap-2">
                {d.telephone && (
                  <Button asChild variant="outline" size="sm" className="h-10">
                    <a href={`tel:${d.telephone}`}><Phone className="h-4 w-4 mr-1.5" aria-hidden="true" />{d.telephone}</a>
                  </Button>
                )}
                {intl && (
                  <Button asChild variant="outline" size="sm" className="h-10">
                    <a href={`https://api.whatsapp.com/send?phone=${intl}&text=${encodeURIComponent(`Bonjour ${d.nom}, ici Tsena Imprimante, suite à votre demande ${d.id} sur notre site.`)}`} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="h-4 w-4 mr-1.5" aria-hidden="true" />WhatsApp
                    </a>
                  </Button>
                )}
                {d.email && (
                  <Button asChild variant="outline" size="sm" className="h-10">
                    <a href={`mailto:${d.email}`}><Mail className="h-4 w-4 mr-1.5" aria-hidden="true" />E-mail</a>
                  </Button>
                )}
                <Button size="sm" className="h-10" onClick={() => onFacturer(d)}>
                  <FileText className="h-4 w-4 mr-1.5" aria-hidden="true" />Faire la facture
                </Button>
                {d.traite ? (
                  <Button variant="ghost" size="sm" className="h-10" disabled={enCours === d.id} onClick={() => marquer(d, false)}>
                    <RotateCcw className="h-4 w-4 mr-1.5" aria-hidden="true" />Remettre à traiter
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="h-10" disabled={enCours === d.id} onClick={() => marquer(d, true)}>
                    <Check className="h-4 w-4 mr-1.5" aria-hidden="true" />Marquer traitée
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default Demandes;
