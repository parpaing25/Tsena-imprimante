import { useCallback, useEffect, useState } from "react";
import { Ban, CheckCircle2, Download, MessageCircle, Plus, Share2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ariary, aujourdhuiMada, dateCourte, ErreurAdmin, MODES_PAIEMENT, type BrouillonFacture, type Facture, type Paiement, type ResumeFactures, type StatutPaiement } from "@/lib/admin";
import { brouillonVide, lireBrouillonGarde, telephoneInternational } from "@/lib/facture";
import EditeurFacture from "./EditeurFacture";
import { definirSignature, envoyerWhatsApp, partagerFacture, peutPartagerFichier, telechargerFacture } from "./envoiFacture";

function etiquette(f: Facture) {
  if (f.statut === "annulee") return { texte: "Annulée", classe: "bg-destructive/10 text-destructive" };
  const reste = f.total - (f.paiement?.montant_paye || 0);
  if (reste <= 0) return { texte: "Payée", classe: "bg-success/10 text-success" };
  if (f.paiement?.statut === "acompte") return { texte: `Acompte · reste ${ariary(reste)}`, classe: "bg-warning/20 text-foreground" };
  return { texte: "À payer", classe: "bg-warning/20 text-foreground" };
}

function ActionsEnvoi({ f, partage }: { f: Facture; partage: boolean }) {
  const [message, setMessage] = useState("");
  const tel = telephoneInternational(f.client.telephone);
  return (
    <>
      <Button variant="outline" size="sm" className="h-10" onClick={() => telechargerFacture(f)}>
        <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />PDF
      </Button>
      {f.statut !== "annulee" && (
        <Button
          variant="outline"
          size="sm"
          className="h-10"
          onClick={() => {
            envoyerWhatsApp(f);
            setMessage(tel ? "PDF téléchargé : glissez-le dans la discussion WhatsApp qui vient de s'ouvrir." : "Pas de numéro malgache sur la facture : choisissez le contact dans WhatsApp, puis glissez-y le PDF téléchargé.");
          }}
        >
          <MessageCircle className="h-4 w-4 mr-1.5" aria-hidden="true" />WhatsApp
        </Button>
      )}
      {partage && f.statut !== "annulee" && (
        <Button variant="outline" size="sm" className="h-10" onClick={() => partagerFacture(f).catch(() => undefined)}>
          <Share2 className="h-4 w-4 mr-1.5" aria-hidden="true" />Partager
        </Button>
      )}
      {message && <p className="basis-full text-xs text-muted-foreground" role="status">{message}</p>}
    </>
  );
}

const Factures = ({ brouillonExterne, onBrouillonPris }: { brouillonExterne: BrouillonFacture | null; onBrouillonPris: () => void }) => {
  const [factures, setFactures] = useState<Facture[] | null>(null);
  const [resume, setResume] = useState<ResumeFactures | null>(null);
  const [erreur, setErreur] = useState("");
  const [edition, setEdition] = useState<BrouillonFacture | null>(null);
  const [derniere, setDerniere] = useState<Facture | null>(null);
  const [aPayer, setAPayer] = useState<Facture | null>(null);
  const [aAnnuler, setAAnnuler] = useState<Facture | null>(null);
  const [partage] = useState(peutPartagerFichier);
  const [signatureOk, setSignatureOk] = useState(false);

  // Signature d'Andry : lue une fois, gardée en mémoire par envoiFacture (jamais dans le stockage)
  useEffect(() => {
    api
      .signature()
      .then((r) => {
        definirSignature(r.image);
        setSignatureOk(r.image !== null);
      })
      .catch(() => setSignatureOk(false));
  }, []);

  const charger = useCallback(async () => {
    try {
      const r = await api.factures();
      setFactures(r.factures);
      setResume(r.resume);
      setErreur("");
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  useEffect(() => {
    if (brouillonExterne) {
      setEdition(brouillonExterne);
      setDerniere(null);
      onBrouillonPris();
    }
  }, [brouillonExterne, onBrouillonPris]);

  const remplacer = (f: Facture) => setFactures((l) => (l ?? []).map((x) => (x.numero === f.numero ? f : x)));

  if (edition) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold">Nouvelle facture</h2>
        <EditeurFacture
          initial={edition}
          prochain={resume?.prochain ?? ""}
          signatureOk={signatureOk}
          onAnnuler={() => setEdition(null)}
          onEmise={(f) => {
            setEdition(null);
            setDerniere(f);
            setFactures((l) => [f, ...(l ?? [])]);
            charger();
          }}
        />
      </div>
    );
  }

  const garde = lireBrouillonGarde();

  return (
    <div className="space-y-5">
      {derniere && (
        <section className="rounded-lg border-2 border-success/50 bg-success/5 p-4 sm:p-5" aria-labelledby="t-emise">
          <h2 id="t-emise" className="flex items-center gap-2 text-lg font-semibold">
            <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />
            Facture {derniere.numero} émise — {ariary(derniere.total)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Pour {derniere.client.nom}. Envoyez-la maintenant :</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <ActionsEnvoi f={derniere} partage={partage} />
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-3 gap-3 flex-1 min-w-[280px] max-w-2xl">
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Facturé ce mois</p><p className="mt-0.5 font-bold tabular-nums">{resume ? ariary(resume.facture_mois) : "…"}</p></div>
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Encaissé ce mois</p><p className="mt-0.5 font-bold tabular-nums">{resume ? ariary(resume.encaisse_mois) : "…"}</p></div>
          <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">Reste à encaisser</p><p className="mt-0.5 font-bold tabular-nums">{resume ? ariary(resume.reste_du) : "…"}</p>{resume && resume.a_relancer > 0 && <p className="text-xs text-muted-foreground">{resume.a_relancer} facture{resume.a_relancer > 1 ? "s" : ""}</p>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {garde && (
            <Button variant="outline" className="h-11" onClick={() => { setEdition(garde); setDerniere(null); }}>
              Reprendre la saisie en cours
            </Button>
          )}
          <Button className="h-11" onClick={() => { setEdition(brouillonVide()); setDerniere(null); }}>
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />Nouvelle facture
          </Button>
        </div>
      </div>

      {erreur && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">{erreur}</p>}
      {!factures && !erreur && <div className="h-32 rounded-lg border bg-card animate-pulse motion-reduce:animate-none" />}
      {factures && factures.length === 0 && (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          Aucune facture pour l'instant. La première émise portera le numéro {resume?.prochain ?? "suivant"}.
        </p>
      )}

      <ul className="space-y-3">
        {(factures ?? []).map((f) => {
          const e = etiquette(f);
          const reste = f.total - (f.paiement?.montant_paye || 0);
          return (
            <li key={f.numero} className={`rounded-lg border bg-card p-4 ${f.statut === "annulee" ? "opacity-70" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm">
                    <span className="font-semibold">{f.numero}</span>
                    <span className="text-muted-foreground"> · {dateCourte(f.emise_le)}</span>
                    <span className={`ml-2 inline-block rounded px-2 py-0.5 text-xs font-semibold ${e.classe}`}>{e.texte}</span>
                  </p>
                  <p className="mt-1 font-medium text-foreground truncate">{f.client.nom}{f.client.entreprise ? ` · ${f.client.entreprise}` : ""}</p>
                  <p className="text-xs text-muted-foreground truncate">{f.lignes.map((l) => `${l.quantite} × ${l.designation}`).join(", ")}</p>
                  {f.statut === "annulee" && f.motif_annulation && <p className="text-xs text-muted-foreground">Motif : {f.motif_annulation}</p>}
                </div>
                <p className={`text-lg font-bold tabular-nums ${f.statut === "annulee" ? "line-through text-muted-foreground" : ""}`}>{ariary(f.total)}</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <ActionsEnvoi f={f} partage={partage} />
                {f.statut !== "annulee" && reste > 0 && (
                  <Button variant="outline" size="sm" className="h-10" onClick={() => setAPayer(f)}>
                    <Wallet className="h-4 w-4 mr-1.5" aria-hidden="true" />Paiement reçu
                  </Button>
                )}
                {f.statut !== "annulee" && (
                  <Button variant="ghost" size="sm" className="h-10 text-muted-foreground" onClick={() => setAAnnuler(f)}>
                    <Ban className="h-4 w-4 mr-1.5" aria-hidden="true" />Annuler
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {aPayer && <FenetrePaiement f={aPayer} onFermer={() => setAPayer(null)} onFait={(f) => { remplacer(f); setAPayer(null); charger(); }} />}
      {aAnnuler && <FenetreAnnulation f={aAnnuler} onFermer={() => setAAnnuler(null)} onFait={(f) => { remplacer(f); setAAnnuler(null); charger(); }} />}
    </div>
  );
};

function FenetrePaiement({ f, onFermer, onFait }: { f: Facture; onFermer: () => void; onFait: (f: Facture) => void }) {
  const [p, setP] = useState<Paiement>({ statut: "payee", mode: f.paiement?.mode || "especes", montant_paye: f.paiement?.montant_paye || 0, date: aujourdhuiMada(), reference: "" });
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const valider = async () => {
    setEnvoi(true);
    try {
      const r = await api.payer(f.numero, p);
      onFait(r.facture);
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Paiement de la facture {f.numero}</DialogTitle>
          <DialogDescription>Total {ariary(f.total)}. Déjà reçu : {ariary(f.paiement?.montant_paye || 0)}. Indiquez ce qui est reçu AU TOTAL.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="inline-flex rounded-md border p-1" role="radiogroup" aria-label="État du paiement">
            {([["payee", "Tout est payé"], ["acompte", "Acompte"]] as [StatutPaiement, string][]).map(([v, t]) => (
              <button key={v} type="button" role="radio" aria-checked={p.statut === v} onClick={() => setP({ ...p, statut: v })} className={`h-10 rounded px-4 text-sm font-medium ${p.statut === v ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}>{t}</button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fp-mode">Moyen</Label>
              <select id="fp-mode" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={p.mode} onChange={(e) => setP({ ...p, mode: e.target.value })}>
                {Object.entries(MODES_PAIEMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {p.statut === "acompte" && (
              <div className="space-y-1.5">
                <Label htmlFor="fp-mt">Reçu au total (Ar)</Label>
                <Input id="fp-mt" inputMode="numeric" value={String(p.montant_paye)} onChange={(e) => setP({ ...p, montant_paye: parseInt(e.target.value.replace(/\D/g, ""), 10) || 0 })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="fp-date">Date</Label>
              <Input id="fp-date" type="date" value={p.date} onChange={(e) => setP({ ...p, date: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fp-ref">Référence</Label>
              <Input id="fp-ref" value={p.reference} onChange={(e) => setP({ ...p, reference: e.target.value })} maxLength={60} />
            </div>
          </div>
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onFermer} disabled={envoi}>Fermer</Button>
          <Button onClick={valider} disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FenetreAnnulation({ f, onFermer, onFait }: { f: Facture; onFermer: () => void; onFait: (f: Facture) => void }) {
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const valider = async () => {
    if (motif.trim().length < 3) {
      setErreur("Écrivez le motif (3 caractères au moins).");
      return;
    }
    setEnvoi(true);
    try {
      const r = await api.annuler(f.numero, motif.trim());
      onFait(r.facture);
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Annuler la facture {f.numero} ?</DialogTitle>
          <DialogDescription>
            Elle reste au registre avec la mention « ANNULÉE » et son numéro n'est jamais réutilisé. Si le client l'a déjà reçue,
            envoyez-lui la version annulée, puis une nouvelle facture.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="fa-motif">Motif</Label>
          <Textarea id="fa-motif" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={200} rows={2} placeholder="ex. erreur sur le nom du client" />
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onFermer} disabled={envoi}>Ne pas annuler</Button>
          <Button variant="destructive" onClick={valider} disabled={envoi}>{envoi ? "Annulation…" : "Annuler la facture"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default Factures;
