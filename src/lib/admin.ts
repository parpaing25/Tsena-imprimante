/**
 * Console d'administration (01/12/2026) — accès au serveur et reconnaissance du navigateur.
 *
 * Le navigateur d'Andry est reconnu par un cookie d'appareil HttpOnly (posé par
 * /api/admin.php?action=appairer, illisible par ce code). Pour ne pas faire payer une
 * requête de plus à chaque visiteur, ce code ne demande l'état au serveur QUE si une
 * marque sans secret existe dans le stockage local (`tsena.admin`), posée au moment de
 * l'enregistrement. Un visiteur ordinaire n'envoie donc rien et ne charge pas la console.
 *
 * La marque ne donne aucun droit : c'est le serveur qui juge, à chaque appel.
 */
import { useEffect, useState } from "react";

const POINT = "/api/admin.php";
const MARQUE = "tsena.admin";

export function marqueAdmin(): boolean {
  try {
    return localStorage.getItem(MARQUE) === "1";
  } catch {
    return false;
  }
}

export function poserMarque(oui: boolean) {
  try {
    if (oui) localStorage.setItem(MARQUE, "1");
    else localStorage.removeItem(MARQUE);
  } catch {
    /* navigation privée : la console reste accessible par /console */
  }
}

export class ErreurAdmin extends Error {
  constructor(public statut: number, message: string, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

async function appel<T>(action: string, opts: { corps?: unknown; params?: Record<string, string | number> } = {}): Promise<T> {
  const q = new URLSearchParams({ action, ...Object.fromEntries(Object.entries(opts.params ?? {}).map(([k, v]) => [k, String(v)])) });
  let rep: Response;
  try {
    rep = await fetch(`${POINT}?${q}`, {
      method: opts.corps === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: opts.corps === undefined ? undefined : { "Content-Type": "application/json" },
      body: opts.corps === undefined ? undefined : JSON.stringify(opts.corps),
    });
  } catch {
    throw new ErreurAdmin(0, "Pas de connexion au serveur. Vérifiez internet et réessayez.");
  }
  let donnees: Record<string, unknown> = {};
  try {
    donnees = await rep.json();
  } catch {
    // o2switch peut répondre une page HTML (pare-feu, 429) : on le dit au lieu de planter
    throw new ErreurAdmin(rep.status, `Réponse illisible du serveur (HTTP ${rep.status}).`);
  }
  if (!rep.ok || donnees.ok !== true) {
    throw new ErreurAdmin(rep.status, String(donnees.erreur ?? `HTTP ${rep.status}`), donnees);
  }
  return donnees as T;
}

// ── Types renvoyés par le serveur ───────────────────────────────────────────

export interface Appareil {
  id: string;
  nom: string;
  cree_le: string;
  navigateur?: string;
  derniere_vue?: string;
  courant?: boolean;
}

export interface Resume {
  visiteurs_aujourdhui: number;
  en_ce_moment: number;
  demandes_a_traiter: number;
}

export interface Etat {
  appareil: Appareil;
  resume: Resume;
}

export interface Classe {
  cle: string;
  n: number;
}

export interface Chiffres {
  visites: number;
  pages: number;
  demandes: number;
  contacts: number;
  devis_pdf: number;
}

export interface ResumeFactures {
  mois: string;
  nombre_mois: number;
  facture_mois: number;
  encaisse_mois: number;
  reste_du: number;
  a_relancer: number;
  nombre_total: number;
  /** numéro que prendra la prochaine facture (2026 part de FA-2026-0151) */
  prochain: string;
}

export interface Stats {
  jours: number;
  genere_le: string;
  en_ce_moment: number;
  aujourdhui: { visiteurs: number; pages: number };
  periode: Chiffres;
  precedente: Chiffres;
  parcours: { visites: number; fiche: number; devis_pdf: number; contacts: number; demandes: number };
  par_jour: { jour: string; visiteurs: number; pages: number; demandes: number }[];
  heures: number[];
  pages: Classe[];
  produits: Classe[];
  provenances: Classe[];
  campagnes: Classe[];
  appareils: Classe[];
  langues: Classe[];
  evenements: Classe[];
  erreurs: Classe[];
  demandes_par_type: Classe[];
  factures: ResumeFactures;
  admin_exclu_depuis: string;
}

export interface Demande {
  id: string;
  recu_le: string;
  type: "contact" | "commande" | "devis" | string;
  nom: string;
  telephone: string;
  email: string;
  entreprise: string;
  region: string;
  sujet: string;
  message: string;
  produits: { id: string; nom: string; quantite: number; prix: number; option: string }[];
  livraison: string;
  total: number;
  page: string;
  traite: boolean;
  factures: string[];
}

export type StatutPaiement = "payee" | "acompte" | "a_payer";

export interface Paiement {
  statut: StatutPaiement;
  mode: string;
  montant_paye: number;
  date: string;
  reference: string;
}

export interface LigneFacture {
  produit_id: string;
  designation: string;
  reference: string;
  numero_serie: string;
  garantie: string;
  quantite: number;
  prix_unitaire: number;
  montant?: number;
}

export interface ClientFacture {
  nom: string;
  entreprise: string;
  telephone: string;
  email: string;
  adresse: string;
}

/** Ce que la console envoie (les totaux sont recalculés par le serveur). */
export interface BrouillonFacture {
  client: ClientFacture;
  lignes: LigneFacture[];
  livraison: { libelle: string; montant: number };
  remise: number;
  paiement: Paiement;
  date_vente: string;
  notes: string;
  source: string;
  /** signature d'Andry sur le PDF (01/12/2026) */
  signee: boolean;
}

export interface Facture extends BrouillonFacture {
  numero: string;
  date: string;
  emise_le: string;
  statut: "emise" | "annulee";
  sous_total: number;
  total: number;
  annulee_le?: string;
  motif_annulation?: string;
  historique?: { quand: string; quoi: string; motif?: string; paiement?: Paiement }[];
}

export const MODES_PAIEMENT: Record<string, string> = {
  especes: "Espèces",
  mvola: "MVola",
  orange_money: "Orange Money",
  airtel_money: "Airtel Money",
  virement: "Virement bancaire",
  cheque: "Chèque",
  autre: "Autre",
};

// ── Appels ──────────────────────────────────────────────────────────────────

export const api = {
  etat: () => appel<{ ok: true } & Etat>("etat"),
  appairer: (code: string, nom = "") => appel<{ ok: true; appareil: Appareil }>("appairer", { corps: { code, nom } }),
  stats: (jours: number) => appel<{ ok: true; stats: Stats }>("stats", { params: { jours } }),
  demandes: (jours = 90) => appel<{ ok: true; demandes: Demande[] }>("demandes", { params: { jours } }),
  marquerDemande: (id: string, traite: boolean) => appel<{ ok: true }>("demande", { corps: { id, traite } }),
  factures: () => appel<{ ok: true; factures: Facture[]; resume: ResumeFactures }>("factures"),
  emettre: (facture: BrouillonFacture) => appel<{ ok: true; facture: Facture }>("facture_emettre", { corps: { facture } }),
  payer: (numero: string, paiement: Paiement) => appel<{ ok: true; facture: Facture }>("facture_paiement", { corps: { numero, paiement } }),
  annuler: (numero: string, motif: string) => appel<{ ok: true; facture: Facture }>("facture_annuler", { corps: { numero, motif } }),
  signature: () => appel<{ ok: true; image: string | null }>("signature"),
  appareils: () => appel<{ ok: true; appareils: Appareil[] }>("appareils"),
  retirerAppareil: (id: string) => appel<{ ok: true }>("appareil_retirer", { corps: { id } }),
};

// ── Reconnaissance, partagée par le bandeau et la console ───────────────────

let enCours: Promise<Etat | null> | null = null;

/**
 * État admin de ce navigateur, demandé une seule fois par chargement de page.
 * `forcer` : demander même sans marque (page /console ouverte directement).
 * Un 403 efface la marque ; une coupure réseau la garde (le serveur n'a rien dit).
 */
export function verifierAdmin(forcer = false): Promise<Etat | null> {
  if (!forcer && !marqueAdmin()) return Promise.resolve(null);
  if (!enCours) {
    enCours = api
      .etat()
      .then((r) => {
        poserMarque(true);
        return { appareil: r.appareil, resume: r.resume };
      })
      .catch((e: unknown) => {
        if (e instanceof ErreurAdmin && e.statut === 403) poserMarque(false);
        enCours = null;
        return null;
      });
  }
  return enCours;
}

export function oublierEtat() {
  enCours = null;
}

export function useAdmin(forcer = false) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [verifie, setVerifie] = useState(false);
  useEffect(() => {
    let vivant = true;
    verifierAdmin(forcer).then((e) => {
      if (!vivant) return;
      setEtat(e);
      setVerifie(true);
    });
    return () => {
      vivant = false;
    };
  }, [forcer]);
  return { etat, verifie, setEtat };
}

// ── Petits outils d'affichage ───────────────────────────────────────────────

export const ariary = (n: number) => `${new Intl.NumberFormat("fr-FR").format(Math.round(n)).replace(/\s/g, " ")} Ar`;

export function dateCourte(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Indian/Antananarivo" });
}

export function dateHeure(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Indian/Antananarivo" });
}

/** Aujourd'hui à Madagascar, au format AAAA-MM-JJ. */
export function aujourdhuiMada(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Antananarivo" }).format(new Date());
}
