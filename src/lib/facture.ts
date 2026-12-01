/**
 * Facture de vente (console, 01/12/2026) — calculs et envoi au client.
 *
 * Les totaux calculés ici servent à l'AFFICHAGE pendant la saisie et à l'aperçu ; ceux qui
 * font foi sont recalculés par le serveur à l'émission (public/api/_admin.php).
 */
import { products } from "@/data/products";
import { aujourdhuiMada, type BrouillonFacture, type Demande, type Facture, type LigneFacture } from "@/lib/admin";

export function totaux(f: Pick<BrouillonFacture, "lignes" | "livraison" | "remise">) {
  const sousTotal = f.lignes.reduce((s, l) => s + (Number(l.quantite) || 0) * (Number(l.prix_unitaire) || 0), 0);
  const livraison = Number(f.livraison.montant) || 0;
  const remise = Number(f.remise) || 0;
  return { sousTotal, livraison, remise, total: sousTotal + livraison - remise };
}

export function ligneVide(): LigneFacture {
  return { produit_id: "", designation: "", reference: "", numero_serie: "", garantie: "", quantite: 1, prix_unitaire: 0 };
}

export function ligneProduit(id: string, quantite = 1, prix?: number): LigneFacture {
  const p = products.find((x) => x.id === id);
  if (!p) return { ...ligneVide(), produit_id: id, quantite };
  return {
    produit_id: p.id,
    designation: p.name,
    reference: p.model,
    numero_serie: "",
    garantie: "",
    quantite,
    prix_unitaire: prix && prix > 0 ? prix : p.priceMin,
  };
}

export function brouillonVide(): BrouillonFacture {
  return {
    client: { nom: "", entreprise: "", telephone: "", email: "", adresse: "" },
    lignes: [ligneVide()],
    livraison: { libelle: "", montant: 0 },
    remise: 0,
    paiement: { statut: "payee", mode: "especes", montant_paye: 0, date: aujourdhuiMada(), reference: "" },
    date_vente: aujourdhuiMada(),
    notes: "",
    source: "",
    signee: true,
  };
}

/**
 * Pré-remplit une facture depuis une demande reçue sur le site (devis ou commande) :
 * client, produits, quantités, prix du devis. La livraison du devis est du texte libre
 * (« Antananarivo · Livraison locale · 10 000 Ar ») : on la recopie en libellé, le montant
 * reste à confirmer — on ne devine pas un chiffre dans du texte.
 */
export function brouillonDepuisDemande(d: Demande): BrouillonFacture {
  const b = brouillonVide();
  b.client = { nom: d.nom, entreprise: d.entreprise || "", telephone: d.telephone || "", email: d.email || "", adresse: d.region || "" };
  const lignes = (d.produits || []).map((p) => {
    const l = ligneProduit(p.id, p.quantite || 1, p.prix);
    if (!l.designation) l.designation = p.nom;
    if (p.option) l.designation = `${l.designation} (${p.option})`.slice(0, 120);
    return l;
  });
  if (lignes.length) b.lignes = lignes;
  b.livraison = { libelle: (d.livraison || "").slice(0, 120), montant: 0 };
  b.source = d.id;
  return b;
}

/** 034 12 345 67 → 261341234567 (format exigé par WhatsApp), ou "" si ce n'est pas un mobile malgache. */
export function telephoneInternational(tel: string): string {
  const t = (tel || "").replace(/[\s.\-()]/g, "");
  const m = t.match(/^(?:\+?261|0)(3[2-4]\d{7}|3[7-8]\d{7})$/);
  return m ? `261${m[1]}` : "";
}

export function nomFichierFacture(f: Pick<Facture, "numero" | "client">): string {
  const client = (f.client.nom || "client")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
  return `Facture-${f.numero}-${client}.pdf`;
}

/** Message qui accompagne la facture sur WhatsApp (sans emoji : wa.me les abîme, banc du 06/09). */
export function messageFacture(f: Facture): string {
  const montant = new Intl.NumberFormat("fr-FR").format(f.total).replace(/\s/g, " ");
  const reste = f.total - (f.paiement?.montant_paye || 0);
  const lignes = [
    `Bonjour ${f.client.nom},`,
    "",
    `Voici votre facture ${f.numero} de Tsena Imprimante, d'un montant de ${montant} Ar.`,
  ];
  if (f.paiement?.statut === "payee") lignes.push("Elle est entièrement réglée. Gardez-la : elle sert de preuve d'achat pour la garantie.");
  else if (reste > 0) lignes.push(`Reste à payer : ${new Intl.NumberFormat("fr-FR").format(reste).replace(/\s/g, " ")} Ar.`);
  lignes.push("", "Misaotra tompoko !", "Tsena Imprimante - 033 71 063 34");
  return lignes.join("\n");
}

export function lienWhatsAppClient(f: Facture): string {
  const tel = telephoneInternational(f.client.telephone);
  const texte = encodeURIComponent(messageFacture(f));
  return tel ? `https://api.whatsapp.com/send?phone=${tel}&text=${texte}` : `https://api.whatsapp.com/send?text=${texte}`;
}

/** Saisie en cours, gardée dans ce navigateur jusqu'à l'émission (confort, jamais la vérité). */
const CLE_BROUILLON = "tsena.console.brouillon";

export function lireBrouillonGarde(): BrouillonFacture | null {
  try {
    const brut = localStorage.getItem(CLE_BROUILLON);
    return brut ? (JSON.parse(brut) as BrouillonFacture) : null;
  } catch {
    return null;
  }
}

export function garderBrouillon(b: BrouillonFacture | null) {
  try {
    if (b) localStorage.setItem(CLE_BROUILLON, JSON.stringify(b));
    else localStorage.removeItem(CLE_BROUILLON);
  } catch {
    /* stockage refusé : la saisie continue, elle ne survivra simplement pas à la fermeture */
  }
}
