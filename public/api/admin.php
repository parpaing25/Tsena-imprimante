<?php
/**
 * /api/admin.php?action=… — console d'administration de Tsena Imprimante (01/12/2026).
 *
 * Seul un navigateur RECONNU (cookie d'appareil pose par l'action `appairer`, voir
 * _admin.php) obtient une reponse ; tout autre appel recoit 403. Les ecritures (POST)
 * exigent en plus la meme origine.
 *
 *   POST appairer           {code, nom?}      → enregistre ce navigateur (cookie)
 *   GET  etat                                 → appareil + resume du bandeau
 *   GET  stats&jours=7|30|90                  → audience, parcours, provenances, heures…
 *   GET  demandes&jours=90                    → demandes recues (coordonnees comprises)
 *   POST demande            {id, traite}      → marquer traitee / a traiter
 *   GET  factures                             → registre replie + resume
 *   POST facture_emettre    {facture}         → numero suivant, sans trou
 *   POST facture_paiement   {numero, paiement}
 *   POST facture_annuler    {numero, motif}
 *   GET  signature                            → signature d'Andry (data: URL) ou null
 *   GET  appareils                            → navigateurs reconnus
 *   POST appareil_retirer   {id}              → oublier un navigateur (celui-ci compris)
 */
declare(strict_types=1);
require __DIR__ . '/_commun.php';
require __DIR__ . '/_admin.php';

header('X-Robots-Tag: noindex, nofollow');

$methode = (string)($_SERVER['REQUEST_METHOD'] ?? '');
$action = (string)($_GET['action'] ?? '');
$corps = [];

if ($methode === 'POST') {
    if (!tsena_origine_ok()) {
        tsena_repondre(403, ['ok' => false, 'erreur' => 'origine refusee']);
    }
    $corps = tsena_json_entree(65536);
    if ($corps === null) {
        tsena_repondre(400, ['ok' => false, 'erreur' => 'JSON invalide']);
    }
} elseif ($methode !== 'GET') {
    tsena_repondre(405, ['ok' => false, 'erreur' => 'methode refusee']);
}

// ── Enregistrement d'un navigateur ────────────────────────────────────────────
if ($action === 'appairer') {
    if ($methode !== 'POST') {
        tsena_repondre(405, ['ok' => false, 'erreur' => 'POST attendu']);
    }
    if (!tsena_limiter('adm-appairer', 10, 3600)) {
        tsena_repondre(429, ['ok' => false, 'erreur' => 'trop d essais, reessayez dans une heure']);
    }
    $ecart = null;
    $raison = tsena_adm_verifier_code(tsena_texte($corps['code'] ?? '', 120), $ecart);
    if ($raison !== '') {
        tsena_journal('journal', date('Y-m') . '.jsonl', ['quand' => date('c'), 'quoi' => 'appairage refuse', 'raison' => $raison]);
        $rep = ['ok' => false, 'erreur' => $raison];
        if ($raison === 'code expire' && $ecart !== null) {
            $rep['ecart_horloge_s'] = $ecart;
        }
        tsena_repondre(403, $rep);
    }
    [$jeton, $fiche] = tsena_adm_enregistrer_appareil(tsena_texte($corps['nom'] ?? '', 40));
    if ($jeton === '') {
        tsena_repondre(500, ['ok' => false, 'erreur' => 'enregistrement impossible']);
    }
    tsena_adm_poser_cookie($jeton, 365 * 86400);
    tsena_journal('journal', date('Y-m') . '.jsonl', ['quand' => date('c'), 'quoi' => 'appareil enregistre', 'id' => $fiche['id'], 'nom' => $fiche['nom']]);
    tsena_telegram("🔐 Tsena Imprimante — console : nouveau navigateur reconnu\n" . $fiche['nom'] . "\nSi ce n'est pas vous : console → Appareils → Oublier.");
    tsena_repondre(200, ['ok' => true, 'appareil' => ['id' => $fiche['id'], 'nom' => $fiche['nom'], 'cree_le' => $fiche['cree_le']]]);
}

// ── Toute autre action : navigateur reconnu obligatoire ──────────────────────
$appareil = tsena_adm_appareil();
if ($appareil === null) {
    if (!tsena_limiter('adm-refus', 200, 3600)) {
        tsena_repondre(429, ['ok' => false, 'erreur' => 'trop de demandes']);
    }
    tsena_repondre(403, ['ok' => false, 'erreur' => 'appareil non reconnu']);
}
tsena_adm_noter_vue($appareil);

$exiger_post = function () use ($methode): void {
    if ($methode !== 'POST') {
        tsena_repondre(405, ['ok' => false, 'erreur' => 'POST attendu']);
    }
};
$jours = fn(int $defaut, int $max) => max(1, min($max, (int)($_GET['jours'] ?? $defaut)));

switch ($action) {
    case 'etat':
        tsena_repondre(200, [
            'ok' => true,
            'appareil' => ['id' => $appareil['id'] ?? '', 'nom' => $appareil['nom'] ?? '', 'cree_le' => $appareil['cree_le'] ?? ''],
            'resume' => tsena_adm_resume_bandeau(),
        ]);

    case 'stats':
        tsena_repondre(200, ['ok' => true, 'stats' => tsena_adm_stats($jours(30, 90))]);

    case 'demandes':
        tsena_repondre(200, ['ok' => true, 'demandes' => tsena_adm_demandes($jours(90, 400))]);

    case 'demande':
        $exiger_post();
        $id = tsena_texte($corps['id'] ?? '', 40);
        if (!preg_match('/^TS-[0-9A-Z-]{4,30}$/', $id)) {
            tsena_repondre(400, ['ok' => false, 'erreur' => 'identifiant invalide']);
        }
        tsena_adm_marquer_demande($id, (bool)($corps['traite'] ?? false))
            ? tsena_repondre(200, ['ok' => true])
            : tsena_repondre(500, ['ok' => false, 'erreur' => 'enregistrement impossible']);

    case 'factures':
        $liste = array_values(tsena_adm_factures());
        usort($liste, fn($a, $b) => strcmp((string)$b['emise_le'], (string)$a['emise_le']));
        tsena_repondre(200, ['ok' => true, 'factures' => $liste, 'resume' => tsena_adm_resume_factures(), 'modes' => TSENA_ADM_MODES]);

    case 'facture_emettre':
        $exiger_post();
        [$fa, $err] = tsena_adm_emettre(is_array($corps['facture'] ?? null) ? $corps['facture'] : []);
        if ($fa === null) {
            tsena_repondre(400, ['ok' => false, 'erreur' => $err]);
        }
        $p = $fa['paiement'];
        $etat = $p['statut'] === 'payee' ? 'payee (' . (TSENA_ADM_MODES[$p['mode']] ?? $p['mode']) . ')'
            : ($p['statut'] === 'acompte' ? 'acompte ' . number_format((int)$p['montant_paye'], 0, ',', ' ') . ' Ar' : 'a payer');
        tsena_telegram(sprintf("🧾 Tsena Imprimante — facture %s emise\n%s — %s Ar, %s", $fa['numero'], $fa['client']['nom'], number_format((int)$fa['total'], 0, ',', ' '), $etat));
        tsena_repondre(200, ['ok' => true, 'facture' => $fa]);

    case 'facture_paiement':
        $exiger_post();
        [$fa, $err, $code] = tsena_adm_payer(tsena_texte($corps['numero'] ?? '', 20), $corps['paiement'] ?? null);
        $fa === null ? tsena_repondre($code, ['ok' => false, 'erreur' => $err]) : tsena_repondre(200, ['ok' => true, 'facture' => $fa]);

    case 'facture_annuler':
        $exiger_post();
        [$fa, $err, $code] = tsena_adm_annuler(tsena_texte($corps['numero'] ?? '', 20), tsena_texte($corps['motif'] ?? '', 200));
        $fa === null ? tsena_repondre($code, ['ok' => false, 'erreur' => $err]) : tsena_repondre(200, ['ok' => true, 'facture' => $fa]);

    case 'signature':
        tsena_repondre(200, ['ok' => true, 'image' => tsena_adm_signature()]);

    case 'appareils':
        tsena_repondre(200, ['ok' => true, 'appareils' => tsena_adm_appareils_publics($appareil)]);

    case 'appareil_retirer':
        $exiger_post();
        $id = tsena_texte($corps['id'] ?? '', 20);
        if (!tsena_adm_retirer_appareil($id)) {
            tsena_repondre(404, ['ok' => false, 'erreur' => 'appareil introuvable']);
        }
        if ($id === ($appareil['id'] ?? '')) {
            tsena_adm_poser_cookie('', 0);
        }
        tsena_repondre(200, ['ok' => true]);

    default:
        tsena_repondre(400, ['ok' => false, 'erreur' => 'action inconnue']);
}
