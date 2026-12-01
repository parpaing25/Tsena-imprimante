import { useCallback, useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ErreurAdmin, oublierEtat, poserMarque, verifierAdmin, type BrouillonFacture, type Demande, type Etat } from "@/lib/admin";
import { brouillonDepuisDemande } from "@/lib/facture";
import TableauDeBord from "@/components/console/TableauDeBord";
import Demandes from "@/components/console/Demandes";
import Factures from "@/components/console/Factures";
import Appareils from "@/components/console/Appareils";

/**
 * /console — console d'administration de Tsena Imprimante (demande d'Andry, 01/12/2026) :
 * tableau de bord des visites, demandes reçues, factures de vente, navigateurs reconnus.
 *
 * Accès : seul un navigateur reconnu par le serveur (cookie d'appareil) voit la console. Le
 * PC d'Andry s'enregistre en ouvrant /console#appairer=<code> (outils/console_admin.py,
 * raccourci « Tsena - Console admin » du Bureau) ; le code vaut 5 minutes et sert une fois.
 * Tout autre visiteur voit « Console réservée » et ne reçoit aucune donnée.
 */

type Etape = "verification" | "appairage" | "refuse" | "ok";

function expliquer(e: unknown): string {
  if (!(e instanceof ErreurAdmin)) return "Erreur inattendue pendant l'enregistrement.";
  if (e.statut === 429) return "Trop d'essais depuis cette connexion : réessayez dans une heure.";
  switch (e.message) {
    case "code expire": {
      const ecart = Number(e.details.ecart_horloge_s ?? 0);
      return Math.abs(ecart) > 600
        ? `Le lien n'est plus valable : l'horloge du PC est décalée d'environ ${Math.round(Math.abs(ecart) / 60)} minutes. Remettez le PC à l'heure, puis relancez le raccourci.`
        : "Le lien n'est valable que 5 minutes. Relancez le raccourci « Tsena - Console admin ».";
    }
    case "code deja utilise":
      return "Ce lien a déjà servi. Relancez le raccourci « Tsena - Console admin ».";
    case "code faux":
      return "Le lien n'est pas reconnu : la clé de ce PC n'est pas celle du serveur.";
    case "cle_admin absente du serveur":
      return "La clé de la console n'est pas encore posée sur le serveur.";
    default:
      return e.message;
  }
}

const Console = () => {
  const [etape, setEtape] = useState<Etape>("verification");
  const [etat, setEtat] = useState<Etat | null>(null);
  const [raison, setRaison] = useState("");
  const [onglet, setOnglet] = useState("tableau");
  const [brouillon, setBrouillon] = useState<BrouillonFacture | null>(null);
  const [aTraiter, setATraiter] = useState<number | null>(null);

  useEffect(() => {
    // Le pré-rendu (scripts/prerender.mjs) peint seulement le cadre de la page : aucun appel.
    if ((window as unknown as { __PRERENDU__?: boolean }).__PRERENDU__) return;
    let vivant = true;
    (async () => {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const code = params.get("appairer");
      let echec = "";
      if (code) {
        // Le code ne reste ni dans la barre d'adresse ni dans la page
        window.history.replaceState(null, "", "/console");
        setEtape("appairage");
        try {
          await api.appairer(code, params.get("nom") ?? "");
          poserMarque(true);
          oublierEtat();
        } catch (e) {
          echec = expliquer(e);
        }
      }
      const e = await verifierAdmin(true);
      if (!vivant) return;
      if (e) {
        setEtat(e);
        setATraiter(e.resume.demandes_a_traiter);
        setEtape("ok");
      } else {
        setRaison(echec);
        setEtape("refuse");
      }
    })();
    return () => {
      vivant = false;
    };
  }, []);

  const facturer = useCallback((d: Demande) => {
    setBrouillon(brouillonDepuisDemande(d));
    setOnglet("factures");
  }, []);
  const brouillonPris = useCallback(() => setBrouillon(null), []);

  return (
    <div className="min-h-screen bg-secondary/60">
      <Helmet>
        <title>Console — Tsena Imprimante</title>
        <meta name="description" content="Console d'administration de Tsena Imprimante, réservée à l'équipe." />
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <header className="border-b bg-card">
        <div className="container mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2 min-w-0">
            <img src="/logo.webp" alt="" width="32" height="32" className="h-8 w-8 object-contain shrink-0" />
            <span className="font-bold text-lg text-foreground truncate">Tsena Imprimante</span>
            <span className="rounded bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Console</span>
          </Link>
          <Link to="/" className="inline-flex h-11 items-center px-2 text-sm font-medium text-primary hover:underline shrink-0">Voir le site</Link>
        </div>
      </header>

      <main className="container mx-auto px-3 sm:px-4 py-5 sm:py-8">
        {etape === "ok" && etat ? (
          <>
            <div className="mb-5">
              <h1 className="text-2xl font-bold text-foreground">Console</h1>
              <p className="text-sm text-muted-foreground">Ce navigateur est reconnu : {etat.appareil.nom}.</p>
            </div>
            <Tabs value={onglet} onValueChange={setOnglet}>
              <TabsList className="h-auto flex-wrap justify-start gap-1 bg-card border p-1 mb-5">
                <TabsTrigger value="tableau" className="h-10 px-4">Tableau de bord</TabsTrigger>
                <TabsTrigger value="demandes" className="h-10 px-4">
                  Demandes{aTraiter ? <span className="ml-1.5 rounded-full bg-accent px-1.5 text-xs text-accent-foreground tabular-nums">{aTraiter}</span> : null}
                </TabsTrigger>
                <TabsTrigger value="factures" className="h-10 px-4">Factures</TabsTrigger>
                <TabsTrigger value="appareils" className="h-10 px-4">Appareils</TabsTrigger>
              </TabsList>
              <TabsContent value="tableau"><TableauDeBord /></TabsContent>
              <TabsContent value="demandes"><Demandes onFacturer={facturer} onCompte={setATraiter} /></TabsContent>
              <TabsContent value="factures"><Factures brouillonExterne={brouillon} onBrouillonPris={brouillonPris} /></TabsContent>
              <TabsContent value="appareils"><Appareils /></TabsContent>
            </Tabs>
          </>
        ) : etape === "refuse" ? (
          <section className="mx-auto max-w-xl rounded-lg border bg-card p-6 sm:p-8 text-center">
            <h1 className="text-2xl font-bold text-foreground">Console réservée</h1>
            <p className="mt-3 text-muted-foreground">
              Cette page sert à l'équipe de Tsena Imprimante. Pour voir nos imprimantes et nos prix,{" "}
              <Link to="/" className="font-medium text-primary underline">retournez au catalogue</Link>.
            </p>
            {raison && <p role="alert" className="mt-5 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-left">{raison}</p>}
            <details className="mt-6 text-left text-sm text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Vous êtes l'équipe Tsena ?</summary>
              <p className="mt-2">Sur le PC du magasin, double-cliquez « Tsena - Console admin » sur le Bureau. Le navigateur qui s'ouvre est reconnu pour un an.</p>
            </details>
          </section>
        ) : (
          <div role="status" aria-live="polite">
            <h1 className="text-2xl font-bold text-foreground">Console</h1>
            <p className="mt-1 text-sm text-muted-foreground">{etape === "appairage" ? "Enregistrement de ce navigateur…" : "Vérification de ce navigateur…"}</p>
            <div className="mt-6 grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[104px] rounded-lg border bg-card" />)}
            </div>
            <div className="mt-5 h-64 rounded-lg border bg-card" aria-hidden="true" />
          </div>
        )}
      </main>
    </div>
  );
};

export default Console;
