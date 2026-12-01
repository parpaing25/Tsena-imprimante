import { Link, useLocation } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { useAdmin } from "@/lib/admin";

/**
 * Bandeau de la console (01/12/2026) : quand le navigateur d'Andry est reconnu, une fine
 * barre apparaît en haut de chaque page avec l'onglet « Console » et trois chiffres du jour.
 *
 * Pour un visiteur, ce composant ne rend RIEN et n'envoie AUCUNE requête : il ne demande
 * l'état au serveur que si la marque `tsena.admin` existe dans ce navigateur (voir lib/admin).
 * Il ne pousse pas la page pour les visiteurs : il n'existe que chez Andry.
 */
const BandeauAdmin = () => {
  const { pathname } = useLocation();
  const { etat } = useAdmin();
  if (!etat || pathname.startsWith("/console")) return null;
  const r = etat.resume;
  return (
    <div className="bg-[hsl(var(--primary-dark))] text-white text-sm" role="region" aria-label="Console admin">
      <div className="container mx-auto px-3 sm:px-4 flex items-center justify-between gap-3 min-h-11 py-1">
        <p className="flex items-center gap-x-3 gap-y-0.5 flex-wrap min-w-0 text-white/90">
          <span className="font-semibold text-white">Ce PC est reconnu</span>
          <span className="tabular-nums">{r.visiteurs_aujourdhui} visiteur{r.visiteurs_aujourdhui > 1 ? "s" : ""} aujourd'hui</span>
          {r.en_ce_moment > 0 && <span className="tabular-nums hidden sm:inline">· {r.en_ce_moment} en ce moment</span>}
          {r.demandes_a_traiter > 0 && (
            <span className="tabular-nums hidden sm:inline">· {r.demandes_a_traiter} demande{r.demandes_a_traiter > 1 ? "s" : ""} à traiter</span>
          )}
        </p>
        <Link
          to="/console"
          className="inline-flex items-center gap-2 rounded-md bg-white text-primary font-semibold px-3 h-9 shrink-0 hover:bg-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
          Console
        </Link>
      </div>
    </div>
  );
};

export default BandeauAdmin;
