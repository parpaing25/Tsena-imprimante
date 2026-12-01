/**
 * Facture de vente en PDF (console d'administration, 01/12/2026).
 *
 * Même charte que la facture proforma (pdfGenerator.ts) : bande bleue, logo, QR. Ce qui
 * change : le numéro vient du SERVEUR (FA-2026-0001, sans trou), chaque ligne porte le
 * numéro de série et la garantie, le bas dit où en est le paiement (payée, acompte, à payer)
 * et le cadre de signature est celui du vendeur, pas un « bon pour accord ».
 *
 * Andry, 01/12/2026 : ne PAS mentionner le NIF ni le STAT sur la facture. Le bas de page porte
 * l'identité de Tsena (adresse, téléphones, e-mail) et rien d'autre.
 *
 * Un APERÇU (sans numéro) porte un filigrane « APERÇU — SANS VALEUR » : il ne peut pas
 * partir chez un client par erreur à la place d'une vraie facture.
 */
import jsPDF from "jspdf";
import { LOGO_DEVIS, QR_DEVIS } from "./devisImages";
import {
  ACCENT,
  ACCENT_CLAIR,
  BORDER,
  BRAND,
  BRAND_DARK,
  HEADER_SUB,
  IDENTITE_LEGALE,
  LIGHT,
  MUTED,
  numberToWords,
  ROW_ALT,
  TEXT,
  WHITE,
  type RGB,
} from "./pdfGenerator";
import { MODES_PAIEMENT, type BrouillonFacture, type Facture } from "@/lib/admin";
import { totaux } from "@/lib/facture";

const VERT: RGB = [22, 120, 60];
const ROUGE: RGB = [185, 28, 28];
const GRIS_TEXTE: RGB = [80, 86, 92];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15;
const RIGHT = PAGE_W - M;
const CONTENT_W = PAGE_W - M * 2;
const MAX_Y = PAGE_H - 18;

const COL_QTY = 128;
const COL_PU = 162;
const COL_TOTAL = RIGHT;
const DESC_W = 98;

const fmt = (n: number) => new Intl.NumberFormat("fr-FR").format(Math.round(n)).replace(/\s/g, " ");
const dateFr = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const capitaliser = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Facture émise, ou brouillon pour l'aperçu (numéro « APERÇU », date du jour). */
export type FacturePdf = Facture | (BrouillonFacture & { numero?: undefined });

export class FactureGenerator {
  private static fill(pdf: jsPDF, c: RGB) { pdf.setFillColor(c[0], c[1], c[2]); }
  private static stroke(pdf: jsPDF, c: RGB) { pdf.setDrawColor(c[0], c[1], c[2]); }
  private static ink(pdf: jsPDF, c: RGB) { pdf.setTextColor(c[0], c[1], c[2]); }

  private static enTete(pdf: jsPDF, apercu: boolean) {
    const bandH = 44;
    this.fill(pdf, BRAND);
    pdf.rect(0, 0, PAGE_W, bandH, "F");
    this.fill(pdf, ACCENT);
    pdf.rect(0, bandH, PAGE_W, 2, "F");

    const logoD = 20, logoY = 7;
    this.fill(pdf, WHITE);
    pdf.roundedRect(M - 1.5, logoY - 1.5, logoD + 3, logoD + 3, 2.5, 2.5, "F");
    try {
      pdf.addImage(LOGO_DEVIS, "PNG", M, logoY, logoD, logoD);
    } catch {
      /* une facture sans logo reste valable */
    }
    const txtX = M + logoD + 6;
    this.ink(pdf, WHITE);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(20);
    pdf.text("TSENA IMPRIMANTE", txtX, 17);
    this.ink(pdf, HEADER_SUB);
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(9);
    pdf.text("Votre partenaire imprimante eto Madagasikara", txtX, 24);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text("Tel 033 71 063 34  ·  032 47 041 43  ·  WhatsApp 032 72 090 33", M, 33);
    pdf.text("tsenaimprimante.fonenako.mg  ·  Avaradoha, Antananarivo 101", M, 38);

    this.ink(pdf, WHITE);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(apercu ? 14 : 18);
    pdf.text(apercu ? "FACTURE — APERÇU" : "FACTURE", RIGHT, 20, { align: "right" });
    this.stroke(pdf, ACCENT_CLAIR);
    pdf.setLineWidth(0.6);
    pdf.line(RIGHT - 30, 23.5, RIGHT, 23.5);
  }

  private static blocs(pdf: jsPDF, f: FacturePdf, numero: string, date: string) {
    const top = 54, boxH = 44, gap = 6;
    const leftW = (CONTENT_W - gap) * 0.58;
    const rightX = M + leftW + gap;
    const rightW = CONTENT_W - leftW - gap;
    this.fill(pdf, LIGHT);
    this.stroke(pdf, BORDER);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(M, top, leftW, boxH, 2.5, 2.5, "FD");
    pdf.roundedRect(rightX, top, rightW, boxH, 2.5, 2.5, "FD");

    const c = f.client;
    this.ink(pdf, BRAND);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("CLIENT", M + 5, top + 8);
    this.ink(pdf, TEXT);
    pdf.setFontSize(11);
    pdf.text(pdf.splitTextToSize(c.nom || "—", leftW - 10)[0], M + 5, top + 16);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    this.ink(pdf, GRIS_TEXTE);
    const lignes: string[] = [];
    if (c.entreprise) lignes.push(c.entreprise);
    if (c.telephone) lignes.push(`Tel : ${c.telephone}`);
    if (c.email) lignes.push(`Email : ${c.email}`);
    if (c.adresse) lignes.push(`Adresse : ${c.adresse}`);
    let cy = top + 23;
    lignes.slice(0, 4).forEach((l) => {
      pdf.text(pdf.splitTextToSize(l, leftW - 10)[0], M + 5, cy);
      cy += 5.5;
    });

    this.ink(pdf, BRAND);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("FACTURE", rightX + 5, top + 8);
    const rInner = rightX + rightW - 5;
    const rows: Array<[string, string]> = [["N°", numero], ["Date", dateFr(date)]];
    if (f.date_vente && f.date_vente !== date) rows.push(["Vente du", dateFr(f.date_vente)]);
    if (f.source) rows.push(["Réf. demande", f.source]);
    let ry = top + 16;
    rows.slice(0, 4).forEach(([label, value]) => {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      this.ink(pdf, MUTED);
      pdf.text(label, rightX + 5, ry);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      this.ink(pdf, TEXT);
      pdf.text(value, rInner, ry, { align: "right" });
      ry += 7.5;
    });
  }

  private static teteTableau(pdf: jsPDF, y: number): number {
    const h = 9;
    this.fill(pdf, BRAND);
    pdf.rect(M, y, CONTENT_W, h, "F");
    this.ink(pdf, WHITE);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.text("DÉSIGNATION", M + 4, y + 6);
    pdf.text("QTÉ", COL_QTY, y + 6, { align: "center" });
    pdf.text("PRIX UNIT. (MGA)", COL_PU, y + 6, { align: "right" });
    pdf.text("TOTAL (MGA)", COL_TOTAL - 3, y + 6, { align: "right" });
    return y + h;
  }

  private static tableau(pdf: jsPDF, f: FacturePdf, startY: number): number {
    let y = this.teteTableau(pdf, startY);
    let debutCadre = startY;
    f.lignes.forEach((l, i) => {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.5);
      const sous: string[] = [];
      const ref = [l.reference ? `Réf. ${l.reference}` : "", l.numero_serie ? `N° de série : ${l.numero_serie}` : ""].filter(Boolean).join("  ·  ");
      if (ref) sous.push(...pdf.splitTextToSize(ref, DESC_W).slice(0, 2));
      if (l.garantie) sous.push(`Garantie : ${l.garantie}`);
      const rowH = Math.max(12, 8 + sous.length * 4);

      if (y + rowH > MAX_Y) {
        this.cadre(pdf, debutCadre, y);
        pdf.addPage();
        y = this.teteTableau(pdf, 20);
        debutCadre = 20;
      }
      if (i % 2 === 1) {
        this.fill(pdf, ROW_ALT);
        pdf.rect(M, y, CONTENT_W, rowH, "F");
      }
      this.ink(pdf, TEXT);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.text(pdf.splitTextToSize(l.designation || "—", DESC_W)[0], M + 4, y + 5);
      this.ink(pdf, MUTED);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.5);
      sous.forEach((s, k) => pdf.text(s, M + 4, y + 9.3 + k * 4));

      const midY = y + 6;
      const q = Number(l.quantite) || 0;
      const pu = Number(l.prix_unitaire) || 0;
      this.ink(pdf, TEXT);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.text(String(q), COL_QTY, midY, { align: "center" });
      pdf.text(fmt(pu), COL_PU, midY, { align: "right" });
      pdf.setFont("helvetica", "bold");
      pdf.text(fmt(q * pu), COL_TOTAL - 3, midY, { align: "right" });

      this.stroke(pdf, BORDER);
      pdf.setLineWidth(0.2);
      pdf.line(M, y + rowH, RIGHT, y + rowH);
      y += rowH;
    });
    this.cadre(pdf, debutCadre, y);
    return y;
  }

  private static cadre(pdf: jsPDF, haut: number, bas: number) {
    this.stroke(pdf, BORDER);
    pdf.setLineWidth(0.3);
    pdf.line(M, haut, M, bas);
    pdf.line(RIGHT, haut, RIGHT, bas);
  }

  /** Conditions (gauche) + totaux (droite) + montant en lettres. Renvoie le bas du bloc. */
  private static totaux(pdf: jsPDF, f: FacturePdf, y: number): number {
    const t = totaux(f);
    const paye = f.paiement?.statut === "payee" ? t.total : f.paiement?.statut === "acompte" ? Number(f.paiement.montant_paye) || 0 : 0;
    const reste = Math.max(0, t.total - paye);

    // Gauche : garantie, livraison, notes
    this.ink(pdf, BRAND);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    // Aucune garantie par défaut (Andry, 01/12/2026 : « les imprimantes avec kit ne sont pas garanties ») :
    // la facture ne parle de garantie que si une ligne en porte une, saisie à la main.
    const avecGarantie = f.lignes.some((l) => l.garantie);
    pdf.text(avecGarantie ? "GARANTIE ET LIVRAISON" : "À SAVOIR", M, y + 4);
    const points = [
      ...(avecGarantie ? ["Durée de garantie indiquée sur chaque ligne."] : []),
      "Conservez cette facture : elle sert de preuve d'achat.",
    ];
    if (f.livraison.libelle) points.push(`Livraison : ${f.livraison.libelle}`);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    let ly = y + 11;
    points.forEach((p) => {
      const morceaux = pdf.splitTextToSize(p, 96).slice(0, 2);
      this.ink(pdf, ACCENT);
      pdf.text("•", M, ly);
      this.ink(pdf, GRIS_TEXTE);
      pdf.text(morceaux, M + 4, ly);
      ly += 4.6 * morceaux.length + 0.8;
    });
    if (f.notes) {
      this.ink(pdf, BRAND);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.text("NOTES", M, ly + 2);
      this.ink(pdf, GRIS_TEXTE);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      const n = pdf.splitTextToSize(f.notes, 98).slice(0, 4);
      pdf.text(n, M, ly + 6.5);
      ly += 6.5 + n.length * 4;
    }

    // Droite : totaux
    const boxX = 120;
    const boxW = RIGHT - boxX;
    const labelX = boxX + 4;
    const valX = RIGHT - 4;
    let ty = y + 4;
    const ligne = (label: string, valeur: string, gras = false, couleur: RGB = TEXT) => {
      pdf.setFont("helvetica", gras ? "bold" : "normal");
      pdf.setFontSize(9.5);
      this.ink(pdf, couleur);
      pdf.text(label, labelX, ty);
      pdf.text(valeur, valX, ty, { align: "right" });
      ty += 6.5;
    };
    ligne("Sous-total", `${fmt(t.sousTotal)} MGA`);
    if (t.livraison > 0) ligne("Livraison", `${fmt(t.livraison)} MGA`);
    if (t.remise > 0) ligne("Remise", `- ${fmt(t.remise)} MGA`);
    this.stroke(pdf, BORDER);
    pdf.setLineWidth(0.3);
    pdf.line(boxX, ty - 3, RIGHT, ty - 3);
    const totalY = ty - 1;
    const totalH = 12;
    this.fill(pdf, BRAND);
    pdf.roundedRect(boxX, totalY, boxW, totalH, 2, 2, "F");
    this.ink(pdf, WHITE);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text("TOTAL", labelX, totalY + 8);
    pdf.setFontSize(12);
    pdf.text(`${fmt(t.total)} MGA`, valX, totalY + 8, { align: "right" });
    ty = totalY + totalH + 6;
    ligne("Déjà payé", `${fmt(paye)} MGA`);
    ligne("Reste à payer", `${fmt(reste)} MGA`, true, reste > 0 ? ACCENT : VERT);

    // Montant en lettres, pleine largeur
    const bas = Math.max(ly, ty) + 3;
    this.ink(pdf, MUTED);
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(9);
    const mots = pdf.splitTextToSize(`Arrêtée la présente facture à la somme de : ${capitaliser(numberToWords(Math.max(0, t.total)))} ariary.`, CONTENT_W);
    pdf.text(mots, M, bas);
    return bas + mots.length * 4.5;
  }

  /** Règlement (gauche) + cadre du vendeur et QR (droite). */
  private static reglement(pdf: jsPDF, f: FacturePdf, y: number, signature: string | null): number {
    const h = 34;
    const colW = (CONTENT_W - 6) / 2;
    const t = totaux(f);
    const p = f.paiement;
    const mode = MODES_PAIEMENT[p?.mode] || p?.mode || "";

    this.fill(pdf, LIGHT);
    this.stroke(pdf, BORDER);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(M, y, colW, h, 2.5, 2.5, "FD");
    this.ink(pdf, BRAND);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("RÈGLEMENT", M + 5, y + 7);
    const texte: string[] = [];
    if (p?.statut === "payee") {
      texte.push(`Payée le ${dateFr(p.date)}`, `Moyen : ${mode}`);
      if (p.reference) texte.push(`Référence : ${p.reference}`);
    } else if (p?.statut === "acompte") {
      texte.push(`Acompte de ${fmt(p.montant_paye)} Ar reçu le ${dateFr(p.date)}`, `Moyen : ${mode}${p.reference ? ` (réf. ${p.reference})` : ""}`);
      texte.push(`Reste à payer : ${fmt(t.total - (Number(p.montant_paye) || 0))} Ar`);
    } else {
      texte.push("À payer à réception.", "Espèces, MVola, Orange Money, Airtel Money", "ou virement (coordonnées sur demande).");
    }
    this.ink(pdf, GRIS_TEXTE);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    texte.slice(0, 4).forEach((l, i) => pdf.text(pdf.splitTextToSize(l, colW - 10)[0], M + 5, y + 13.5 + i * 5));

    const sx = M + colW + 6;
    this.stroke(pdf, BORDER);
    pdf.roundedRect(sx, y, colW, h, 2.5, 2.5, "D");
    this.ink(pdf, BRAND);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("POUR TSENA IMPRIMANTE", sx + 5, y + 7);
    this.ink(pdf, MUTED);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text("Signature et cachet", sx + 5, y + 12.5);
    this.stroke(pdf, BORDER);
    pdf.setLineWidth(0.25);
    pdf.line(sx + 5, y + 27, sx + colW - 34, y + 27);
    // Signature d'Andry (01/12/2026) : 538 × 338 px, trait bleu sur fond transparent, posée sur le
    // trait de signature (15 mm de haut). Seulement si la facture est marquée signée ET que l'image a
    // été lue : une facture sans image reste une facture valable, jamais d'échec pour une image.
    if (f.signee && signature) {
      try {
        const hauteur = 15;
        const largeur = hauteur * (538 / 338);
        const place = colW - 34 - 5;
        pdf.addImage(signature, "PNG", sx + 5 + (place - largeur) / 2, y + 13.5, largeur, hauteur);
      } catch {
        /* image illisible : la facture part sans signature, le cadre reste à signer à la main */
      }
    }
    try {
      pdf.addImage(QR_DEVIS, "PNG", sx + colW - 27, y + 8, 21, 21);
      this.ink(pdf, MUTED);
      pdf.setFontSize(6);
      pdf.text("Notre catalogue", sx + colW - 16.5, y + 32, { align: "center" });
    } catch {
      /* le QR est un bonus */
    }
    return y + h + 6;
  }

  /** Tampon en biais (PAYÉE / ANNULÉE) ou filigrane d'aperçu. */
  private static tampon(pdf: jsPDF, texte: string, couleur: RGB, x: number, y: number, taille: number, angle: number, opacite: number) {
    const avecOpacite = (o: number) => {
      try {
        const G = (pdf as unknown as { GState: new (o: { opacity: number }) => unknown }).GState;
        (pdf as unknown as { setGState: (g: unknown) => void }).setGState(new G({ opacity: o }));
      } catch {
        /* jsPDF sans GState : tampon opaque, toujours lisible */
      }
    };
    avecOpacite(opacite);
    this.ink(pdf, couleur);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(taille);
    pdf.text(texte, x, y, { angle, align: "center" });
    avecOpacite(1);
  }

  private static pied(pdf: jsPDF, numero: string) {
    const pages = pdf.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      pdf.setPage(p);
      // Mentions : l'identité de Tsena, sans NIF ni STAT (Andry, 01/12/2026)
      this.ink(pdf, MUTED);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.8);
      pdf.text(pdf.splitTextToSize(IDENTITE_LEGALE, CONTENT_W)[0], M, MAX_Y - 5);
      pdf.text("Montants en ariary (MGA).", M, MAX_Y - 1.4);
      const bandY = PAGE_H - 10;
      this.fill(pdf, BRAND_DARK);
      pdf.rect(0, bandY, PAGE_W, 10, "F");
      this.ink(pdf, HEADER_SUB);
      pdf.setFontSize(7.5);
      pdf.text(`Facture ${numero}   ·   tsenaimprimante.fonenako.mg   ·   033 71 063 34`, M, bandY + 6.3);
      pdf.setFontSize(7);
      pdf.text(`Page ${p} / ${pages}`, RIGHT, bandY + 6.3, { align: "right" });
    }
  }

  static generer(f: FacturePdf, aujourdhui: string, signature: string | null = null): jsPDF {
    const apercu = !f.numero;
    const numero = f.numero || "APERÇU";
    const date = "date" in f && f.date ? f.date : aujourdhui;
    const pdf = new jsPDF("p", "mm", "a4");

    this.enTete(pdf, apercu);
    this.blocs(pdf, f, numero, date);
    let y = this.tableau(pdf, f, 102) + 9;

    const hauteurBas = 62 + (f.notes ? 22 : 0) + 40;
    if (y + hauteurBas > MAX_Y - 8) {
      pdf.addPage();
      y = 24;
    }
    const hautTotaux = y;
    const pageTotaux = pdf.getNumberOfPages();
    y = this.totaux(pdf, f, y);
    y += 4;
    if (y + 36 > MAX_Y - 8) {
      pdf.addPage();
      y = 24;
    }
    this.reglement(pdf, f, y, signature);

    if (!apercu && "statut" in f && f.statut === "annulee") {
      pdf.setPage(1);
      this.tampon(pdf, "ANNULÉE", ROUGE, PAGE_W / 2, 175, 64, 28, 0.35);
      this.ink(pdf, ROUGE);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.text(`Facture annulée${f.motif_annulation ? ` : ${f.motif_annulation}` : ""}`.slice(0, 110), M, 50.5);
    } else if (f.paiement?.statut === "payee") {
      // Tampon « PAYÉE » à gauche des totaux, sur la page qui les porte
      pdf.setPage(pageTotaux);
      this.tampon(pdf, "PAYÉE", VERT, 70, hautTotaux + 42, 30, 14, 0.28);
    }
    if (apercu) {
      for (let p = 1; p <= pdf.getNumberOfPages(); p++) {
        pdf.setPage(p);
        this.tampon(pdf, "APERÇU — SANS VALEUR", MUTED, PAGE_W / 2, 190, 46, 35, 0.18);
      }
    }
    this.pied(pdf, numero);
    return pdf;
  }
}
