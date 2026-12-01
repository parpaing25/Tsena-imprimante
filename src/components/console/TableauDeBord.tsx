import { useCallback, useEffect, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { products } from "@/data/products";
import { api, ariary, dateCourte, ErreurAdmin, type Chiffres, type Stats } from "@/lib/admin";
import { BarresVerticales, ListeClassee, type Point } from "./Graphiques";

const PERIODES = [7, 30, 90] as const;

const NOMS_EVENEMENTS: Record<string, string> = {
  clic_appel: "Clic « Appeler »",
  clic_whatsapp: "Clic WhatsApp",
  clic_messenger: "Clic Messenger",
  commande_envoyee: "Commande envoyée",
  devis_pdf: "Devis PDF",
  devis_envoye: "Devis envoyé",
  contact_envoye: "Message de contact",
  formulaire_erreur: "Formulaire en erreur",
  tuto_lu: "Tuto regardé",
};

const NOMS_PAGES: Record<string, string> = {
  "/": "Accueil",
  "/comparer": "Comparateur",
  "/conseils": "Conseils",
  "/faq": "FAQ",
  "/aide": "Aide",
  "/tutos": "Tutos",
  "/blog": "Blog",
  "/mentions-legales": "Mentions légales",
  "/privacy": "Confidentialité",
  "/terms": "Conditions",
  "/console": "Console",
};

const nomProduit = (id: string) => products.find((p) => p.id === id)?.name ?? id;
const nomPage = (p: string) => {
  if (NOMS_PAGES[p]) return NOMS_PAGES[p];
  const m = /^\/imprimantes\/(.+)$/.exec(p);
  if (m) return nomProduit(m[1]);
  const b = /^\/blog\/(.+)$/.exec(p);
  return b ? `Article ${b[1]}` : p;
};
const NOMS_APPAREILS: Record<string, string> = { mobile: "Téléphone", ordinateur: "Ordinateur", tablette: "Tablette" };
const NOMS_LANGUES: Record<string, string> = { fr: "Français", mg: "Malgache", en: "Anglais", de: "Allemand", it: "Italien", zh: "Chinois" };

const jourCourt = (iso: string) => {
  const [, m, j] = iso.split("-");
  return `${j}/${m}`;
};
const jourLong = (iso: string) =>
  new Date(`${iso}T12:00:00+03:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Indian/Antananarivo" });

function Evolution({ maintenant, avant, jours }: { maintenant: number; avant: number; jours: number }) {
  if (avant === 0 && maintenant === 0) return <span className="text-muted-foreground">comme les {jours} j précédents</span>;
  if (avant === 0) return <span className="text-muted-foreground">rien les {jours} j précédents</span>;
  const pct = Math.round(((maintenant - avant) / avant) * 100);
  const signe = pct > 0 ? "▲ +" : pct < 0 ? "▼ " : "= ";
  return (
    <span className="text-muted-foreground tabular-nums">
      {signe}{pct} % <span className="sr-only">par rapport aux</span><span aria-hidden="true">vs</span> {jours} j précédents
    </span>
  );
}

function Tuile({ titre, valeur, sous }: { titre: string; valeur: string; sous?: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4 min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{titre}</p>
      <p className="mt-1 text-2xl sm:text-3xl font-bold tabular-nums text-foreground truncate">{valeur}</p>
      {sous && <p className="mt-1 text-xs leading-snug">{sous}</p>}
    </div>
  );
}

function Carte({ titre, children, aide }: { titre: string; children: ReactNode; aide?: string }) {
  return (
    <section className="rounded-lg border bg-card p-4 sm:p-5 min-w-0">
      <h2 className="text-base font-semibold text-foreground">{titre}</h2>
      {aide && <p className="text-xs text-muted-foreground mt-0.5">{aide}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const TableauDeBord = () => {
  const [jours, setJours] = useState<number>(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [erreur, setErreur] = useState("");
  const [charge, setCharge] = useState(false);

  const charger = useCallback(async (j: number) => {
    setCharge(true);
    try {
      const r = await api.stats(j);
      setStats(r.stats);
      setErreur("");
    } catch (e) {
      setErreur(e instanceof ErreurAdmin ? e.message : "Erreur inattendue");
    } finally {
      setCharge(false);
    }
  }, []);

  useEffect(() => {
    charger(jours);
    // « En ce moment » reste vivant : on relit chaque minute tant que l'onglet est visible.
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") charger(jours);
    }, 60000);
    return () => window.clearInterval(t);
  }, [jours, charger]);

  const s = stats;
  const p: Chiffres | undefined = s?.periode;
  const prec: Chiffres | undefined = s?.precedente;

  const pointsJours: Point[] = (s?.par_jour ?? []).map((d, i, tout) => {
    const pas = tout.length <= 7 ? 1 : tout.length <= 31 ? 5 : 15;
    return {
      cle: d.jour,
      libelle: i % pas === 0 || i === tout.length - 1 ? jourCourt(d.jour) : "",
      valeur: d.visiteurs,
      details: [jourLong(d.jour), `${d.visiteurs} visiteur${d.visiteurs > 1 ? "s" : ""}`, `${d.pages} page${d.pages > 1 ? "s" : ""} vue${d.pages > 1 ? "s" : ""}`, `${d.demandes} demande${d.demandes > 1 ? "s" : ""}`],
    };
  });
  const pointsHeures: Point[] = (s?.heures ?? []).map((n, h) => ({
    cle: String(h),
    libelle: h % 3 === 0 ? `${h}h` : "",
    valeur: n,
    details: [`De ${h} h à ${h + 1} h`, `${n} page${n > 1 ? "s" : ""} vue${n > 1 ? "s" : ""}`],
  }));
  const heureForte = s && s.heures.some((n) => n > 0) ? s.heures.indexOf(Math.max(...s.heures)) : -1;
  const totalAppareils = (s?.appareils ?? []).reduce((t, a) => t + a.n, 0);
  const totalLangues = (s?.langues ?? []).reduce((t, a) => t + a.n, 0);
  const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)} %` : "");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border bg-card p-1" role="group" aria-label="Période">
          {PERIODES.map((j) => (
            <button
              key={j}
              type="button"
              onClick={() => setJours(j)}
              aria-pressed={jours === j}
              className={`h-9 min-w-[64px] rounded px-3 text-sm font-medium ${jours === j ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-secondary"}`}
            >
              {j} jours
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {s && <span>Mis à jour à {new Date(s.genere_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Indian/Antananarivo" })}</span>}
          <Button variant="outline" size="sm" className="h-9" onClick={() => charger(jours)} disabled={charge}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${charge ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
            Actualiser
          </Button>
        </div>
      </div>

      {erreur && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-foreground">Les chiffres n'ont pas pu être lus : {erreur}</p>}

      {!s && !erreur && <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[104px] rounded-lg border bg-card animate-pulse motion-reduce:animate-none" />)}</div>}

      {s && p && prec && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            <Tuile
              titre="Visiteurs aujourd'hui"
              valeur={String(s.aujourdhui.visiteurs)}
              sous={
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  {s.en_ce_moment > 0 && <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />}
                  {s.en_ce_moment} en ce moment
                </span>
              }
            />
            <Tuile titre={`Visites sur ${s.jours} jours`} valeur={String(p.visites)} sous={<Evolution maintenant={p.visites} avant={prec.visites} jours={s.jours} />} />
            <Tuile titre="Pages vues" valeur={String(p.pages)} sous={<Evolution maintenant={p.pages} avant={prec.pages} jours={s.jours} />} />
            <Tuile titre="Demandes reçues" valeur={String(p.demandes)} sous={<Evolution maintenant={p.demandes} avant={prec.demandes} jours={s.jours} />} />
            <Tuile titre="Appels et WhatsApp" valeur={String(p.contacts)} sous={<Evolution maintenant={p.contacts} avant={prec.contacts} jours={s.jours} />} />
            <Tuile
              titre="Facturé ce mois"
              valeur={ariary(s.factures.facture_mois)}
              sous={<span className="text-muted-foreground">{s.factures.nombre_mois} facture{s.factures.nombre_mois > 1 ? "s" : ""} · encaissé {ariary(s.factures.encaisse_mois)}</span>}
            />
          </div>

          <Carte titre="Visiteurs par jour" aide="Un visiteur qui revient trois jours compte trois fois : le site ne garde aucun identifiant d'un jour à l'autre.">
            <BarresVerticales points={pointsJours} titre="Visiteurs par jour" unite="visite" />
          </Carte>

          <div className="grid gap-5 lg:grid-cols-2">
            <Carte
              titre="Heures de visite"
              aide={heureForte >= 0 ? `Le plus de pages vues entre ${heureForte} h et ${heureForte + 1} h (heure de Madagascar) : un bon créneau pour publier sur Facebook.` : "Heure de Madagascar."}
            >
              <BarresVerticales points={pointsHeures} titre="Pages vues par heure" unite="page vue" hauteur={140} />
            </Carte>
            <Carte titre="Du passage à la demande" aide="Sur la période. Les visites se comptent par jour ; les clics et les demandes à l'unité.">
              <ListeClassee
                max={s.parcours.visites}
                lignes={[
                  { cle: "v", libelle: "Visites", valeur: s.parcours.visites },
                  { cle: "f", libelle: "Ont ouvert une fiche imprimante", valeur: s.parcours.fiche, note: pct(s.parcours.fiche, s.parcours.visites) },
                  { cle: "d", libelle: "Devis PDF", valeur: s.parcours.devis_pdf },
                  { cle: "c", libelle: "Appels, WhatsApp, Messenger", valeur: s.parcours.contacts },
                  { cle: "r", libelle: "Demandes enregistrées", valeur: s.parcours.demandes },
                ]}
              />
            </Carte>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Carte titre="Imprimantes les plus regardées" aide="Pages vues des fiches produit.">
              <ListeClassee lignes={s.produits.map((x) => ({ cle: x.cle, libelle: nomProduit(x.cle), valeur: x.n }))} vide="Aucune fiche ouverte sur la période" />
            </Carte>
            <Carte titre="D'où viennent les visiteurs" aide="Pages vues, selon le site d'où vient le clic.">
              <ListeClassee lignes={s.provenances.map((x) => ({ cle: x.cle, libelle: x.cle, valeur: x.n }))} />
              {s.campagnes.length > 0 && (
                <>
                  <h3 className="mt-5 mb-3 text-sm font-semibold text-foreground">Liens marqués (publications)</h3>
                  <ListeClassee lignes={s.campagnes.map((x) => ({ cle: x.cle, libelle: x.cle, valeur: x.n }))} />
                </>
              )}
            </Carte>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Carte titre="Téléphone ou ordinateur">
              <ListeClassee max={totalAppareils} lignes={s.appareils.map((x) => ({ cle: x.cle, libelle: NOMS_APPAREILS[x.cle] ?? x.cle, valeur: x.n, note: pct(x.n, totalAppareils) }))} />
              {s.langues.length > 0 && (
                <>
                  <h3 className="mt-5 mb-3 text-sm font-semibold text-foreground">Langue du téléphone</h3>
                  <ListeClassee max={totalLangues} lignes={s.langues.map((x) => ({ cle: x.cle, libelle: NOMS_LANGUES[x.cle] ?? x.cle, valeur: x.n, note: pct(x.n, totalLangues) }))} />
                </>
              )}
            </Carte>
            <Carte titre="Pages les plus vues">
              <ListeClassee lignes={s.pages.slice(0, 8).map((x) => ({ cle: x.cle, libelle: nomPage(x.cle), valeur: x.n }))} />
            </Carte>
            <Carte titre="Gestes des visiteurs">
              <ListeClassee lignes={s.evenements.map((x) => ({ cle: x.cle, libelle: NOMS_EVENEMENTS[x.cle] ?? x.cle, valeur: x.n }))} vide="Aucun clic mesuré sur la période" />
            </Carte>
          </div>

          {s.erreurs.length > 0 && (
            <Carte titre="Erreurs vues par les visiteurs" aide="Erreurs JavaScript remontées par les navigateurs. Une erreur qui revient souvent mérite d'être corrigée.">
              <ListeClassee lignes={s.erreurs.map((x) => ({ cle: x.cle, libelle: x.cle, valeur: x.n }))} />
            </Carte>
          )}

          <p className="text-xs text-muted-foreground leading-relaxed">
            Ce que ces chiffres ne disent pas : les appels reçus sans passer par le site, les ventes conclues ailleurs, les visiteurs qui
            refusent la mesure (« Do Not Track ») et les robots, qui ne sont pas comptés.
            {s.admin_exclu_depuis && <> Les visites de ce PC ne sont plus comptées depuis le {dateCourte(s.admin_exclu_depuis)}.</>}
          </p>
        </>
      )}
    </div>
  );
};

export default TableauDeBord;
