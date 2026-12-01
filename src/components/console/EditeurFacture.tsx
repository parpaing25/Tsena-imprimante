import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Eye, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { products } from "@/data/products";
import { api, ariary, ErreurAdmin, MODES_PAIEMENT, type BrouillonFacture, type Facture, type LigneFacture, type StatutPaiement } from "@/lib/admin";
import { garderBrouillon, ligneProduit, ligneVide, telephoneInternational, totaux } from "@/lib/facture";
import { telechargerApercu } from "./envoiFacture";

/** Mêmes refus que le serveur (_admin.php), dits avant l'envoi. */
function verifier(b: BrouillonFacture): string[] {
  const e: string[] = [];
  const t = totaux(b);
  if (b.client.nom.trim().length < 2) e.push("Le nom du client manque.");
  if (b.client.telephone.trim() && !telephoneInternational(b.client.telephone)) e.push("Le téléphone doit être un mobile malgache (032, 033, 034, 037, 038).");
  if (b.client.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.client.email.trim())) e.push("L'e-mail est mal écrit.");
  if (!b.lignes.length) e.push("Ajoutez au moins une ligne.");
  b.lignes.forEach((l, i) => {
    if (!l.designation.trim()) e.push(`Ligne ${i + 1} : la désignation manque.`);
    if (!Number.isInteger(l.quantite) || l.quantite < 1 || l.quantite > 999) e.push(`Ligne ${i + 1} : quantité entre 1 et 999.`);
    if (!Number.isInteger(l.prix_unitaire) || l.prix_unitaire < 0) e.push(`Ligne ${i + 1} : prix invalide.`);
  });
  if (b.remise > t.sousTotal + t.livraison) e.push("La remise dépasse le montant.");
  if (t.total <= 0) e.push("Le total doit être positif.");
  if (b.paiement.statut !== "a_payer" && !MODES_PAIEMENT[b.paiement.mode]) e.push("Choisissez le moyen de paiement.");
  if (b.paiement.statut === "acompte" && (b.paiement.montant_paye < 1 || b.paiement.montant_paye >= t.total)) e.push("L'acompte doit être inférieur au total.");
  return e;
}

const entier = (v: string) => {
  const n = parseInt(v.replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
};

function Champ({ id, label, children, className = "" }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`space-y-1.5 min-w-0 ${className}`}>
      <Label htmlFor={id} className="text-sm">{label}</Label>
      {children}
    </div>
  );
}

const EditeurFacture = ({ initial, prochain, signatureOk, onAnnuler, onEmise }: {
  initial: BrouillonFacture;
  prochain: string;
  signatureOk: boolean;
  onAnnuler: () => void;
  onEmise: (f: Facture) => void;
}) => {
  const [b, setB] = useState<BrouillonFacture>(initial);
  const [tentee, setTentee] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreurServeur, setErreurServeur] = useState("");

  useEffect(() => {
    garderBrouillon(b);
  }, [b]);

  const t = useMemo(() => totaux(b), [b]);
  const paye = b.paiement.statut === "payee" ? t.total : b.paiement.statut === "acompte" ? b.paiement.montant_paye : 0;
  const erreurs = verifier(b);

  const majClient = (k: keyof BrouillonFacture["client"], v: string) => setB((x) => ({ ...x, client: { ...x.client, [k]: v } }));
  const majLigne = (i: number, l: Partial<LigneFacture>) => setB((x) => ({ ...x, lignes: x.lignes.map((y, k) => (k === i ? { ...y, ...l } : y)) }));
  const retirerLigne = (i: number) => setB((x) => ({ ...x, lignes: x.lignes.filter((_, k) => k !== i) }));
  const ajouter = (l: LigneFacture) =>
    setB((x) => {
      const seuleVide = x.lignes.length === 1 && !x.lignes[0].designation.trim();
      return { ...x, lignes: seuleVide ? [l] : [...x.lignes, l] };
    });
  const majPaiement = (p: Partial<BrouillonFacture["paiement"]>) => setB((x) => ({ ...x, paiement: { ...x.paiement, ...p } }));

  const demanderEmission = () => {
    setTentee(true);
    setErreurServeur("");
    if (erreurs.length === 0) setConfirmer(true);
  };

  const emettre = async () => {
    setEnvoi(true);
    try {
      const r = await api.emettre(b);
      garderBrouillon(null);
      onEmise(r.facture);
    } catch (e) {
      setErreurServeur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
      setConfirmer(false);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby="t-client">
        <h2 id="t-client" className="text-base font-semibold">Client</h2>
        {b.source && <p className="text-xs text-muted-foreground mt-0.5">Depuis la demande {b.source}</p>}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Champ id="c-nom" label="Nom *"><Input id="c-nom" value={b.client.nom} onChange={(e) => majClient("nom", e.target.value)} maxLength={80} autoComplete="off" /></Champ>
          <Champ id="c-tel" label="Téléphone (pour WhatsApp)"><Input id="c-tel" value={b.client.telephone} onChange={(e) => majClient("telephone", e.target.value)} inputMode="tel" placeholder="034 12 345 67" maxLength={30} /></Champ>
          <Champ id="c-ent" label="Entreprise"><Input id="c-ent" value={b.client.entreprise} onChange={(e) => majClient("entreprise", e.target.value)} maxLength={120} /></Champ>
          <Champ id="c-mail" label="E-mail"><Input id="c-mail" type="email" value={b.client.email} onChange={(e) => majClient("email", e.target.value)} maxLength={120} /></Champ>
          <Champ id="c-adr" label="Adresse" className="sm:col-span-2"><Input id="c-adr" value={b.client.adresse} onChange={(e) => majClient("adresse", e.target.value)} placeholder="Quartier, ville" maxLength={160} /></Champ>
        </div>
      </section>

      <section className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby="t-lignes">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="t-lignes" className="text-base font-semibold">Articles vendus</h2>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="ajout-catalogue">Ajouter une imprimante du catalogue</label>
            <select
              id="ajout-catalogue"
              className="h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm"
              value=""
              onChange={(e) => e.target.value && ajouter(ligneProduit(e.target.value))}
            >
              <option value="">+ Imprimante du catalogue…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — {ariary(p.priceMin)}</option>
              ))}
            </select>
            <Button type="button" variant="outline" className="h-10" onClick={() => ajouter(ligneVide())}>
              <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />Ligne libre
            </Button>
          </div>
        </div>
        <ol className="mt-4 space-y-4">
          {b.lignes.map((l, i) => (
            <li key={i} className="rounded-md border p-3 sm:p-4" aria-label={`Ligne ${i + 1}`}>
              <div className="grid gap-3 sm:grid-cols-6">
                <Champ id={`l${i}-d`} label="Désignation *" className="sm:col-span-4"><Input id={`l${i}-d`} value={l.designation} onChange={(e) => majLigne(i, { designation: e.target.value })} maxLength={120} /></Champ>
                <Champ id={`l${i}-r`} label="Référence" className="sm:col-span-2"><Input id={`l${i}-r`} value={l.reference} onChange={(e) => majLigne(i, { reference: e.target.value })} maxLength={60} /></Champ>
                <Champ id={`l${i}-s`} label="N° de série" className="sm:col-span-3"><Input id={`l${i}-s`} value={l.numero_serie} onChange={(e) => majLigne(i, { numero_serie: e.target.value })} placeholder="Sur l'étiquette de l'imprimante" maxLength={120} /></Champ>
                <Champ id={`l${i}-g`} label="Garantie" className="sm:col-span-3"><Input id={`l${i}-g`} value={l.garantie} onChange={(e) => majLigne(i, { garantie: e.target.value })} placeholder="ex. 12 mois" maxLength={60} /></Champ>
                <Champ id={`l${i}-q`} label="Quantité" className="sm:col-span-1"><Input id={`l${i}-q`} inputMode="numeric" value={String(l.quantite)} onChange={(e) => majLigne(i, { quantite: entier(e.target.value) })} /></Champ>
                <Champ id={`l${i}-p`} label="Prix unitaire (Ar)" className="sm:col-span-2"><Input id={`l${i}-p`} inputMode="numeric" value={String(l.prix_unitaire)} onChange={(e) => majLigne(i, { prix_unitaire: entier(e.target.value) })} /></Champ>
                <div className="sm:col-span-3 flex items-end justify-between gap-3">
                  <p className="text-sm pb-2"><span className="text-muted-foreground">Montant </span><span className="font-semibold tabular-nums">{ariary(l.quantite * l.prix_unitaire)}</span></p>
                  <Button type="button" variant="ghost" className="h-10 text-muted-foreground" onClick={() => retirerLigne(i)} disabled={b.lignes.length === 1}>
                    <Trash2 className="h-4 w-4 mr-1.5" aria-hidden="true" />Retirer
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4 grid gap-4 sm:grid-cols-6">
          <Champ id="liv-l" label="Livraison (libellé)" className="sm:col-span-3"><Input id="liv-l" value={b.livraison.libelle} onChange={(e) => setB((x) => ({ ...x, livraison: { ...x.livraison, libelle: e.target.value } }))} placeholder="ex. Livraison à Ivandry" maxLength={120} /></Champ>
          <Champ id="liv-m" label="Livraison (Ar)" className="sm:col-span-1"><Input id="liv-m" inputMode="numeric" value={String(b.livraison.montant)} onChange={(e) => setB((x) => ({ ...x, livraison: { ...x.livraison, montant: entier(e.target.value) } }))} /></Champ>
          <Champ id="remise" label="Remise (Ar)" className="sm:col-span-1"><Input id="remise" inputMode="numeric" value={String(b.remise)} onChange={(e) => setB((x) => ({ ...x, remise: entier(e.target.value) }))} /></Champ>
          <Champ id="dv" label="Date de vente" className="sm:col-span-1"><Input id="dv" type="date" value={b.date_vente} onChange={(e) => setB((x) => ({ ...x, date_vente: e.target.value }))} /></Champ>
        </div>
      </section>

      <section className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby="t-paie">
        <h2 id="t-paie" className="text-base font-semibold">Paiement</h2>
        <div className="mt-3 inline-flex flex-wrap rounded-md border bg-background p-1" role="radiogroup" aria-label="État du paiement">
          {([["payee", "Payée"], ["acompte", "Acompte"], ["a_payer", "À payer"]] as [StatutPaiement, string][]).map(([v, txt]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={b.paiement.statut === v}
              onClick={() => majPaiement({ statut: v })}
              className={`h-10 rounded px-4 text-sm font-medium ${b.paiement.statut === v ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}
            >
              {txt}
            </button>
          ))}
        </div>
        {b.paiement.statut !== "a_payer" && (
          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <Champ id="p-mode" label="Moyen">
              <select id="p-mode" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={b.paiement.mode} onChange={(e) => majPaiement({ mode: e.target.value })}>
                <option value="">Choisir…</option>
                {Object.entries(MODES_PAIEMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Champ>
            {b.paiement.statut === "acompte" && (
              <Champ id="p-mt" label="Montant reçu (Ar)"><Input id="p-mt" inputMode="numeric" value={String(b.paiement.montant_paye)} onChange={(e) => majPaiement({ montant_paye: entier(e.target.value) })} /></Champ>
            )}
            <Champ id="p-date" label="Date du paiement"><Input id="p-date" type="date" value={b.paiement.date} onChange={(e) => majPaiement({ date: e.target.value })} /></Champ>
            <Champ id="p-ref" label="Référence (n° de transaction)"><Input id="p-ref" value={b.paiement.reference} onChange={(e) => majPaiement({ reference: e.target.value })} maxLength={60} /></Champ>
          </div>
        )}
        <Champ id="notes" label="Notes sur la facture" className="mt-4"><Textarea id="notes" value={b.notes} onChange={(e) => setB((x) => ({ ...x, notes: e.target.value }))} maxLength={500} rows={2} /></Champ>
        <div className="mt-4 flex items-start gap-3">
          <input
            id="signee"
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]"
            checked={Boolean(b.signee)}
            onChange={(e) => setB((x) => ({ ...x, signee: e.target.checked }))}
          />
          <div className="min-w-0">
            <Label htmlFor="signee" className="text-sm">Signer la facture avec ma signature</Label>
            <p className="text-xs text-muted-foreground">
              {signatureOk
                ? "Elle se place dans le cadre « Pour Tsena Imprimante » du PDF."
                : "Signature pas encore posée sur le serveur : la facture partira avec un cadre à signer à la main."}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-lg border bg-card p-4 sm:p-5" aria-label="Totaux">
        <dl className="grid grid-cols-2 gap-y-1.5 text-sm max-w-sm ml-auto tabular-nums">
          <dt className="text-muted-foreground">Sous-total</dt><dd className="text-right">{ariary(t.sousTotal)}</dd>
          {t.livraison > 0 && <><dt className="text-muted-foreground">Livraison</dt><dd className="text-right">{ariary(t.livraison)}</dd></>}
          {t.remise > 0 && <><dt className="text-muted-foreground">Remise</dt><dd className="text-right">- {ariary(t.remise)}</dd></>}
          <dt className="font-semibold text-base pt-1 border-t">Total</dt><dd className="text-right font-bold text-base pt-1 border-t">{ariary(t.total)}</dd>
          <dt className="text-muted-foreground">Payé</dt><dd className="text-right">{ariary(paye)}</dd>
          <dt className="font-medium">Reste à payer</dt><dd className="text-right font-semibold">{ariary(Math.max(0, t.total - paye))}</dd>
        </dl>
      </section>

      {tentee && erreurs.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
          <p className="font-semibold">À corriger avant d'émettre :</p>
          <ul className="mt-1 list-disc pl-5">{erreurs.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {erreurServeur && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">Le serveur a refusé la facture : {erreurServeur}. Aucun numéro n'a été attribué.</p>}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className="h-11" onClick={onAnnuler}>Fermer</Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => telechargerApercu(b)}>
          <Eye className="h-4 w-4 mr-1.5" aria-hidden="true" />Aperçu PDF
        </Button>
        <Button type="button" className="h-11" onClick={demanderEmission}>
          <Send className="h-4 w-4 mr-1.5" aria-hidden="true" />Émettre la facture
        </Button>
      </div>
      <p className="text-xs text-muted-foreground text-right">La saisie est gardée dans ce navigateur jusqu'à l'émission. L'aperçu ne prend pas de numéro.</p>

      <AlertDialog open={confirmer} onOpenChange={(o) => !envoi && setConfirmer(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Émettre la facture de {ariary(t.total)} ?</AlertDialogTitle>
            <AlertDialogDescription>
              Elle prendra le numéro {prochain || "suivant"}{b.signee && signatureOk ? ", avec votre signature" : ", sans signature"}. Une
              facture émise ne se modifie plus : on peut seulement enregistrer un paiement ou l'annuler, et son numéro reste au registre.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={envoi}>Revenir</AlertDialogCancel>
            <AlertDialogAction
              disabled={envoi}
              onClick={(e) => {
                e.preventDefault();
                emettre();
              }}
            >
              {envoi ? "Émission…" : "Émettre"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default EditeurFacture;
