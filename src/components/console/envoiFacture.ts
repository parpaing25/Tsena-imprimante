/**
 * Télécharger, envoyer sur WhatsApp ou partager une facture (console, 01/12/2026).
 *
 * Tout est SYNCHRONE après le clic (le générateur est importé statiquement dans le morceau
 * de la console) : Chrome n'autorise l'ouverture d'une fenêtre que juste après un geste, et
 * un `await` avant `window.open` faisait bloquer la fenêtre WhatsApp.
 *
 * Un lien WhatsApp ne transporte que du TEXTE : sur le PC, le PDF se télécharge et la
 * discussion du client s'ouvre avec le message prêt ; on y glisse le fichier. Au téléphone,
 * « Partager » joint le fichier lui-même (Web Share, niveau 2).
 */
import { FactureGenerator, type FacturePdf } from "@/utils/factureGenerator";
import { aujourdhuiMada, type Facture } from "@/lib/admin";
import { lienWhatsAppClient, messageFacture, nomFichierFacture } from "@/lib/facture";

/**
 * Signature d'Andry (data: URL lue par /api/admin.php?action=signature), gardée en MÉMOIRE seulement :
 * jamais dans le stockage du navigateur. Posée par Factures.tsx au chargement du volet.
 */
let signature: string | null = null;

export function definirSignature(image: string | null) {
  signature = image;
}

export function signatureDisponible() {
  return signature !== null;
}

export function pdfFacture(f: FacturePdf) {
  return FactureGenerator.generer(f, aujourdhuiMada(), signature);
}

export function telechargerFacture(f: Facture) {
  pdfFacture(f).save(nomFichierFacture(f));
}

export function envoyerWhatsApp(f: Facture) {
  // « noopener » : window.open rend toujours null dans ce cas, on ne s'en sert donc pas comme preuve
  window.open(lienWhatsAppClient(f), "_blank", "noopener");
  telechargerFacture(f);
}

export function fichierFacture(f: Facture): File {
  return new File([pdfFacture(f).output("blob")], nomFichierFacture(f), { type: "application/pdf" });
}

export function peutPartagerFichier(): boolean {
  try {
    const essai = new File([new Blob(["%PDF"])], "essai.pdf", { type: "application/pdf" });
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [essai] });
  } catch {
    return false;
  }
}

export async function partagerFacture(f: Facture) {
  const fichier = fichierFacture(f);
  await navigator.share({ files: [fichier], title: `Facture ${f.numero}`, text: messageFacture(f) });
}

/**
 * Aperçu sans numéro, TÉLÉCHARGÉ (filigrane « APERÇU — SANS VALEUR »). Pas d'onglet blob: :
 * il hérite de la CSP du site (object-src 'none', frame-src 'self') et la visionneuse PDF de
 * Chrome peut y être refusée sans aucun message.
 */
export function telechargerApercu(f: FacturePdf) {
  const client = (f.client.nom || "client").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9]+/g, "-").slice(0, 30);
  pdfFacture(f).save(`Apercu-facture-${client}.pdf`);
}
