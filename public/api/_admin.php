<?php
/**
 * Console d'administration (01/12/2026) — socle commun : reconnaissance du navigateur
 * d'Andry, registre des factures, statistiques. Inclus par admin.php et evenement.php ;
 * jamais servi seul (.htaccess refuse tout fichier _*.php).
 *
 * RECONNAISSANCE DU PC. L'adresse IP ne convient pas : chez YAS elle change et elle est
 * partagee entre abonnes (un inconnu sur la meme antenne aurait vu la console). Le PC
 * d'Andry garde la cle `cle_admin` (~/.tsena-secrets/cle_admin.txt, la meme que dans
 * <home>/.tsena-secrets/config.php). outils/console_admin.py ouvre
 *     /console#appairer=<t>.<n>.<sig>      sig = HMAC-SHA256(cle_admin, "appairer|t|n")
 * Le code vaut 5 minutes et ne sert qu'une fois : la cle elle-meme ne quitte jamais le PC,
 * et l'historique du navigateur ne garde qu'un code mort. En echange, le serveur pose un
 * cookie d'appareil (HttpOnly, Secure, SameSite=Strict, Path=/api/) dont il ne garde que
 * l'empreinte sha256.
 *
 * FACTURES. Numerotees par le serveur, sans trou, par annee (FA-2026-0001…), sous verrou.
 * Le registre est un journal en ajout seul (factures/registre.jsonl) : une facture emise ne
 * se modifie ni ne s'efface ; on enregistre un paiement ou on l'annule, et le numero reste.
 */
declare(strict_types=1);

if (basename((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === '_admin.php') {
    http_response_code(404);
    exit;
}

const TSENA_ADM_COOKIE = 'tsena_admin';
const TSENA_ADM_TZ = 'Indian/Antananarivo';
/**
 * Premier numero de facture par annee. Andry, 01/12/2026 : « ne commence pas en 0001, on est deja en
 * decembre » → 2026 part de FA-2026-0151, puis la suite continue sans trou. Une annee absente d'ici
 * commence a 0001.
 */
const TSENA_ADM_DEPART = ['2026' => 151];
const TSENA_ADM_MODES = [
    'especes' => 'Espèces',
    'mvola' => 'MVola',
    'orange_money' => 'Orange Money',
    'airtel_money' => 'Airtel Money',
    'virement' => 'Virement bancaire',
    'cheque' => 'Chèque',
    'autre' => 'Autre',
];

function tsena_adm_tz(): DateTimeZone
{
    return new DateTimeZone(TSENA_ADM_TZ);
}

function tsena_adm_maintenant(): DateTimeImmutable
{
    return new DateTimeImmutable('now', tsena_adm_tz());
}

function tsena_adm_dossier(): string
{
    $d = tsena_dossier_donnees() . '/admin';
    if (!is_dir($d)) {
        @mkdir($d, 0700, true);
    }
    return $d;
}

function tsena_adm_lire_json(string $f): array
{
    if (!is_file($f)) {
        return [];
    }
    $d = json_decode((string)@file_get_contents($f), true);
    return is_array($d) ? $d : [];
}

/** Ecriture atomique (fichier temporaire puis renommage) : jamais de JSON a moitie ecrit. */
function tsena_adm_ecrire_json(string $f, array $d): bool
{
    $tmp = $f . '.' . bin2hex(random_bytes(4)) . '.tmp';
    $json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($json === false || @file_put_contents($tmp, $json, LOCK_EX) === false) {
        return false;
    }
    if (!@rename($tmp, $f)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

function tsena_adm_lire_jsonl(string $f): array
{
    $out = [];
    if (!is_file($f)) {
        return $out;
    }
    foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $l) {
        $x = json_decode($l, true);
        if (is_array($x)) {
            $out[] = $x;
        }
    }
    return $out;
}

/** Execute $fn sous un verrou exclusif nomme (un fichier .lock dans admin/). */
function tsena_adm_sous_verrou(string $nom, callable $fn)
{
    $h = @fopen(tsena_adm_dossier() . '/' . $nom . '.lock', 'c');
    if ($h === false) {
        throw new RuntimeException('verrou impossible : ' . $nom);
    }
    try {
        flock($h, LOCK_EX);
        return $fn();
    } finally {
        flock($h, LOCK_UN);
        fclose($h);
    }
}

/** Entier borne, ou null si la valeur n'est pas un entier (« 12abc », 1.5, tableau…). */
function tsena_adm_entier(mixed $v, int $min, int $max): ?int
{
    if (is_int($v)) {
        $n = $v;
    } elseif (is_string($v) && preg_match('/^-?\d{1,12}$/', trim($v))) {
        $n = (int)trim($v);
    } elseif (is_float($v) && floor($v) === $v && abs($v) < 1e12) {
        $n = (int)$v;
    } else {
        return null;
    }
    return ($n < $min || $n > $max) ? null : $n;
}

function tsena_adm_date_valide(string $d): bool
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m)) {
        return false;
    }
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Appareils reconnus
// ─────────────────────────────────────────────────────────────────────────────

function tsena_adm_fichier_appareils(): string
{
    return tsena_adm_dossier() . '/appareils.json';
}

/** Le navigateur qui appelle est-il enregistre ? Sa fiche, ou null. */
function tsena_adm_appareil(): ?array
{
    $jeton = (string)($_COOKIE[TSENA_ADM_COOKIE] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $jeton)) {
        return null;
    }
    $empreinte = hash('sha256', $jeton);
    foreach (tsena_adm_lire_json(tsena_adm_fichier_appareils()) as $a) {
        if (is_array($a) && isset($a['empreinte']) && hash_equals((string)$a['empreinte'], $empreinte)) {
            return $a;
        }
    }
    return null;
}

/** Nom lisible tire du navigateur : « Chrome sur Windows ». */
function tsena_adm_nom_navigateur(string $ua): string
{
    $nav = preg_match('/Edg\//', $ua) ? 'Edge' : (preg_match('/Firefox\//', $ua) ? 'Firefox' : (preg_match('/OPR\//', $ua) ? 'Opera' : (preg_match('/Chrome\//', $ua) ? 'Chrome' : (preg_match('/Safari\//', $ua) ? 'Safari' : 'Navigateur'))));
    $os = preg_match('/Windows/', $ua) ? 'Windows' : (preg_match('/Android/', $ua) ? 'Android' : (preg_match('/iPhone|iPad/', $ua) ? 'iPhone' : (preg_match('/Mac OS/', $ua) ? 'Mac' : (preg_match('/Linux/', $ua) ? 'Linux' : 'appareil inconnu'))));
    return $nav . ' sur ' . $os;
}

/**
 * Verifie un code d'appairage. Renvoie '' s'il est bon, sinon la raison du refus.
 * $ecart recoit l'ecart d'horloge (secondes) quand le code est expire : une horloge de PC
 * decalee de plus de 5 minutes se voit ainsi au lieu de passer pour un code faux.
 */
function tsena_adm_verifier_code(string $code, ?int &$ecart = null): string
{
    $cle = (string)(tsena_config()['cle_admin'] ?? '');
    if (strlen($cle) < 32) {
        return 'cle_admin absente du serveur';
    }
    if (!preg_match('/^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/', $code, $m)) {
        return 'code illisible';
    }
    $attendu = hash_hmac('sha256', 'appairer|' . $m[1] . '|' . $m[2], $cle);
    if (!hash_equals($attendu, $m[3])) {
        return 'code faux';
    }
    $ecart = time() - (int)$m[1];
    if (abs($ecart) > 300) {
        return 'code expire';
    }
    return tsena_adm_sous_verrou('nonces', function () use ($m): string {
        $f = tsena_adm_dossier() . '/codes-utilises.json';
        $vus = array_filter(tsena_adm_lire_json($f), fn($t) => is_int($t) && $t > time() - 1200);
        if (isset($vus[$m[2]])) {
            return 'code deja utilise';
        }
        $vus[$m[2]] = time();
        return tsena_adm_ecrire_json($f, $vus) ? '' : 'enregistrement impossible';
    });
}

/** Enregistre le navigateur qui appelle ; renvoie [jeton, fiche]. Dix appareils au plus. */
function tsena_adm_enregistrer_appareil(string $nom): array
{
    $jeton = bin2hex(random_bytes(32));
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    $fiche = [
        'id' => bin2hex(random_bytes(6)),
        'empreinte' => hash('sha256', $jeton),
        'nom' => $nom !== '' ? $nom : tsena_adm_nom_navigateur($ua),
        'navigateur' => mb_substr($ua, 0, 160),
        'cree_le' => tsena_adm_maintenant()->format('c'),
        'derniere_vue' => tsena_adm_maintenant()->format('c'),
    ];
    $ok = tsena_adm_sous_verrou('appareils', function () use ($fiche): bool {
        $liste = array_values(array_filter(tsena_adm_lire_json(tsena_adm_fichier_appareils()), 'is_array'));
        usort($liste, fn($a, $b) => strcmp((string)($b['derniere_vue'] ?? ''), (string)($a['derniere_vue'] ?? '')));
        $liste = array_slice($liste, 0, 9);
        $liste[] = $fiche;
        return tsena_adm_ecrire_json(tsena_adm_fichier_appareils(), $liste);
    });
    return $ok ? [$jeton, $fiche] : ['', []];
}

function tsena_adm_poser_cookie(string $jeton, int $duree): void
{
    setcookie(TSENA_ADM_COOKIE, $jeton, [
        'expires' => $duree > 0 ? time() + $duree : time() - 3600,
        'path' => '/api/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

/** Note la derniere visite d'un appareil (au plus une ecriture par heure). */
function tsena_adm_noter_vue(array $appareil): void
{
    $derniere = date_create_immutable((string)($appareil['derniere_vue'] ?? ''));
    if ($derniere !== false && $derniere > tsena_adm_maintenant()->modify('-1 hour')) {
        return;
    }
    tsena_adm_sous_verrou('appareils', function () use ($appareil): void {
        $liste = tsena_adm_lire_json(tsena_adm_fichier_appareils());
        foreach ($liste as $i => $a) {
            if (is_array($a) && ($a['id'] ?? '') === ($appareil['id'] ?? null)) {
                $liste[$i]['derniere_vue'] = tsena_adm_maintenant()->format('c');
            }
        }
        tsena_adm_ecrire_json(tsena_adm_fichier_appareils(), $liste);
    });
}

function tsena_adm_retirer_appareil(string $id): bool
{
    return tsena_adm_sous_verrou('appareils', function () use ($id): bool {
        $liste = array_values(array_filter(tsena_adm_lire_json(tsena_adm_fichier_appareils()), 'is_array'));
        $reste = array_values(array_filter($liste, fn($a) => ($a['id'] ?? '') !== $id));
        if (count($reste) === count($liste)) {
            return false;
        }
        return tsena_adm_ecrire_json(tsena_adm_fichier_appareils(), $reste);
    });
}

/** Liste des appareils pour la console (sans l'empreinte). */
function tsena_adm_appareils_publics(?array $courant): array
{
    $out = [];
    foreach (tsena_adm_lire_json(tsena_adm_fichier_appareils()) as $a) {
        if (!is_array($a)) {
            continue;
        }
        $out[] = [
            'id' => (string)($a['id'] ?? ''),
            'nom' => (string)($a['nom'] ?? ''),
            'navigateur' => (string)($a['navigateur'] ?? ''),
            'cree_le' => (string)($a['cree_le'] ?? ''),
            'derniere_vue' => (string)($a['derniere_vue'] ?? ''),
            'courant' => $courant !== null && ($a['id'] ?? '') === ($courant['id'] ?? null),
        ];
    }
    return $out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Demandes des clients (leads)
// ─────────────────────────────────────────────────────────────────────────────

function tsena_adm_leads(?DateTimeImmutable $depuis = null): array
{
    $out = [];
    foreach (glob(tsena_dossier_donnees() . '/leads/*.jsonl') ?: [] as $f) {
        foreach (tsena_adm_lire_jsonl($f) as $x) {
            if (!isset($x['id'], $x['recu_le'])) {
                continue;
            }
            $q = date_create_immutable((string)$x['recu_le']);
            if ($q === false || ($depuis !== null && $q < $depuis)) {
                continue;
            }
            $x['_quand'] = $q;
            $out[] = $x;
        }
    }
    usort($out, fn($a, $b) => $b['_quand'] <=> $a['_quand']);
    return $out;
}

function tsena_adm_fichier_traitees(): string
{
    return tsena_adm_dossier() . '/demandes-traitees.json';
}

/** Demandes pour la console : coordonnees comprises (reservees a l'appareil reconnu). */
function tsena_adm_demandes(int $jours): array
{
    $depuis = tsena_adm_maintenant()->setTime(0, 0)->modify('-' . ($jours - 1) . ' days');
    $traitees = tsena_adm_lire_json(tsena_adm_fichier_traitees());
    $factures_par_source = [];
    foreach (tsena_adm_factures() as $fa) {
        $src = (string)($fa['source'] ?? '');
        if ($src !== '' && ($fa['statut'] ?? '') !== 'annulee') {
            $factures_par_source[$src][] = (string)$fa['numero'];
        }
    }
    $out = [];
    foreach (array_slice(tsena_adm_leads($depuis), 0, 300) as $x) {
        $id = (string)$x['id'];
        unset($x['_quand'], $x['visiteur']);
        $x['traite'] = (bool)($traitees[$id]['traite'] ?? ($x['traite'] ?? false));
        $x['factures'] = $factures_par_source[$id] ?? [];
        $out[] = $x;
    }
    return $out;
}

function tsena_adm_marquer_demande(string $id, bool $traite): bool
{
    return tsena_adm_sous_verrou('traitees', function () use ($id, $traite): bool {
        $t = tsena_adm_lire_json(tsena_adm_fichier_traitees());
        $t[$id] = ['traite' => $traite, 'quand' => tsena_adm_maintenant()->format('c')];
        return tsena_adm_ecrire_json(tsena_adm_fichier_traitees(), $t);
    });
}

function tsena_adm_demandes_a_traiter(int $jours = 30): int
{
    $depuis = tsena_adm_maintenant()->setTime(0, 0)->modify('-' . ($jours - 1) . ' days');
    $traitees = tsena_adm_lire_json(tsena_adm_fichier_traitees());
    $n = 0;
    foreach (tsena_adm_leads($depuis) as $x) {
        if (!(bool)($traitees[(string)$x['id']]['traite'] ?? ($x['traite'] ?? false))) {
            $n++;
        }
    }
    return $n;
}

// ─────────────────────────────────────────────────────────────────────────────
// Factures
// ─────────────────────────────────────────────────────────────────────────────

function tsena_adm_fichier_registre(): string
{
    return tsena_dossier_donnees() . '/factures/registre.jsonl';
}

/** Etat de toutes les factures, replie depuis le registre (numero => facture). */
function tsena_adm_factures(): array
{
    $f = [];
    foreach (tsena_adm_lire_jsonl(tsena_adm_fichier_registre()) as $ev) {
        $quoi = (string)($ev['quoi'] ?? '');
        if ($quoi === 'emise' && is_array($ev['facture'] ?? null) && isset($ev['facture']['numero'])) {
            $fa = $ev['facture'];
            $fa['historique'] = [['quand' => (string)($ev['quand'] ?? ''), 'quoi' => 'emise']];
            $f[(string)$fa['numero']] = $fa;
            continue;
        }
        $n = (string)($ev['numero'] ?? '');
        if (!isset($f[$n])) {
            continue;
        }
        if ($quoi === 'paiement' && is_array($ev['paiement'] ?? null)) {
            $f[$n]['paiement'] = $ev['paiement'];
            $f[$n]['historique'][] = ['quand' => (string)($ev['quand'] ?? ''), 'quoi' => 'paiement', 'paiement' => $ev['paiement']];
        } elseif ($quoi === 'annulee') {
            $f[$n]['statut'] = 'annulee';
            $f[$n]['annulee_le'] = (string)($ev['quand'] ?? '');
            $f[$n]['motif_annulation'] = (string)($ev['motif'] ?? '');
            $f[$n]['historique'][] = ['quand' => (string)($ev['quand'] ?? ''), 'quoi' => 'annulee', 'motif' => (string)($ev['motif'] ?? '')];
        }
    }
    return $f;
}

/** Valide un paiement pour un total donne : [paiement, erreur]. */
function tsena_adm_normaliser_paiement(mixed $p, int $total): array
{
    if (!is_array($p)) {
        $p = [];
    }
    $statut = tsena_texte($p['statut'] ?? 'a_payer', 12);
    if (!in_array($statut, ['payee', 'acompte', 'a_payer'], true)) {
        return [null, 'statut de paiement inconnu'];
    }
    $mode = tsena_texte($p['mode'] ?? '', 20);
    if ($statut === 'a_payer') {
        $mode = '';
    } elseif (!array_key_exists($mode, TSENA_ADM_MODES)) {
        return [null, 'moyen de paiement manquant'];
    }
    $paye = 0;
    if ($statut === 'payee') {
        $paye = $total;
    } elseif ($statut === 'acompte') {
        $paye = tsena_adm_entier($p['montant_paye'] ?? null, 1, max(1, $total - 1));
        if ($paye === null || $paye >= $total) {
            return [null, "l'acompte doit etre compris entre 1 Ar et le total moins 1 Ar"];
        }
    }
    $date = tsena_texte($p['date'] ?? '', 10);
    if ($statut === 'a_payer') {
        $date = '';
    } elseif ($date === '') {
        $date = tsena_adm_maintenant()->format('Y-m-d');
    } elseif (!tsena_adm_date_valide($date)) {
        return [null, 'date de paiement invalide'];
    }
    return [[
        'statut' => $statut,
        'mode' => $mode,
        'montant_paye' => $paye,
        'date' => $date,
        'reference' => $statut === 'a_payer' ? '' : tsena_texte($p['reference'] ?? '', 60),
    ], ''];
}

/**
 * Valide une facture envoyee par la console : [facture sans numero, erreur].
 * Les totaux sont RECALCULES ici : ceux du navigateur ne font jamais foi.
 */
function tsena_adm_normaliser_facture(array $d): array
{
    $c = is_array($d['client'] ?? null) ? $d['client'] : [];
    $nom = tsena_texte($c['nom'] ?? '', 80);
    if (mb_strlen($nom) < 2) {
        return [null, 'nom du client manquant'];
    }
    $tel = preg_replace('/[\s.\-]/', '', tsena_texte($c['telephone'] ?? '', 30)) ?? '';
    if ($tel !== '' && !preg_match('/^(\+261|261|0)(3[2-4]|3[7-8])\d{7}$/', $tel)) {
        return [null, 'telephone invalide (numero malgache attendu)'];
    }
    $email = tsena_texte($c['email'] ?? '', 120);
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return [null, 'e-mail invalide'];
    }
    $client = [
        'nom' => $nom,
        'entreprise' => tsena_texte($c['entreprise'] ?? '', 120),
        'telephone' => $tel,
        'email' => $email,
        'adresse' => tsena_texte($c['adresse'] ?? '', 160),
    ];

    $brutes = is_array($d['lignes'] ?? null) ? array_values($d['lignes']) : [];
    if (count($brutes) === 0) {
        return [null, 'aucune ligne sur la facture'];
    }
    if (count($brutes) > 30) {
        return [null, '30 lignes au plus'];
    }
    $lignes = [];
    $sous_total = 0;
    foreach ($brutes as $i => $l) {
        if (!is_array($l)) {
            return [null, 'ligne ' . ($i + 1) . ' illisible'];
        }
        $designation = tsena_texte($l['designation'] ?? '', 120);
        if ($designation === '') {
            return [null, 'ligne ' . ($i + 1) . ' : designation manquante'];
        }
        $q = tsena_adm_entier($l['quantite'] ?? null, 1, 999);
        $pu = tsena_adm_entier($l['prix_unitaire'] ?? null, 0, 500000000);
        if ($q === null || $pu === null) {
            return [null, 'ligne ' . ($i + 1) . ' : quantite ou prix invalide'];
        }
        $lignes[] = [
            'produit_id' => tsena_texte($l['produit_id'] ?? '', 60),
            'designation' => $designation,
            'reference' => tsena_texte($l['reference'] ?? '', 60),
            'numero_serie' => tsena_texte($l['numero_serie'] ?? '', 120),
            'garantie' => tsena_texte($l['garantie'] ?? '', 60),
            'quantite' => $q,
            'prix_unitaire' => $pu,
            'montant' => $q * $pu,
        ];
        $sous_total += $q * $pu;
    }

    $lv = is_array($d['livraison'] ?? null) ? $d['livraison'] : [];
    $liv_montant = tsena_adm_entier($lv['montant'] ?? 0, 0, 10000000);
    if ($liv_montant === null) {
        return [null, 'montant de livraison invalide'];
    }
    $remise = tsena_adm_entier($d['remise'] ?? 0, 0, 1000000000);
    if ($remise === null || $remise > $sous_total + $liv_montant) {
        return [null, 'remise invalide'];
    }
    $total = $sous_total + $liv_montant - $remise;
    if ($total <= 0) {
        return [null, 'le total doit etre positif'];
    }
    [$paiement, $err] = tsena_adm_normaliser_paiement($d['paiement'] ?? [], $total);
    if ($paiement === null) {
        return [null, $err];
    }
    $date_vente = tsena_texte($d['date_vente'] ?? '', 10);
    if ($date_vente !== '' && !tsena_adm_date_valide($date_vente)) {
        return [null, 'date de vente invalide'];
    }
    $source = tsena_texte($d['source'] ?? '', 40);
    if ($source !== '' && !preg_match('/^TS-[0-9A-Z-]{4,30}$/', $source)) {
        $source = '';
    }
    return [[
        'client' => $client,
        'lignes' => $lignes,
        'livraison' => ['libelle' => tsena_texte($lv['libelle'] ?? '', 120), 'montant' => $liv_montant],
        'remise' => $remise,
        'sous_total' => $sous_total,
        'total' => $total,
        'paiement' => $paiement,
        'date_vente' => $date_vente,
        'notes' => tsena_texte($d['notes'] ?? '', 500),
        'source' => $source,
        // Signature d'Andry sur le PDF (01/12/2026) : retenue avec la facture, pour qu'un PDF
        // retelecharge plus tard soit le meme que celui envoye au client.
        'signee' => ($d['signee'] ?? false) === true,
    ], ''];
}

/** Numero que recevra la prochaine facture de l'annee $an (le plus grand + 1, jamais sous le depart). */
function tsena_adm_prochain_numero(array $factures, string $an): string
{
    $max = 0;
    foreach (array_keys($factures) as $num) {
        if (preg_match('/^FA-' . $an . '-(\d{4,})$/', (string)$num, $m)) {
            $max = max($max, (int)$m[1]);
        }
    }
    return sprintf('FA-%s-%04d', $an, max($max + 1, (int)(TSENA_ADM_DEPART[$an] ?? 1)));
}

/** Emet une facture : numero suivant de l'annee, attribue sous verrou. [facture, erreur]. */
function tsena_adm_emettre(array $d): array
{
    [$fa, $err] = tsena_adm_normaliser_facture($d);
    if ($fa === null) {
        return [null, $err];
    }
    return tsena_adm_sous_verrou('factures', function () use ($fa): array {
        $maintenant = tsena_adm_maintenant();
        $fa = [
            'numero' => tsena_adm_prochain_numero(tsena_adm_factures(), $maintenant->format('Y')),
            'date' => $maintenant->format('Y-m-d'),
            'emise_le' => $maintenant->format('c'),
            'statut' => 'emise',
        ] + $fa;
        if (!tsena_journal('factures', 'registre.jsonl', ['quoi' => 'emise', 'quand' => $maintenant->format('c'), 'facture' => $fa])) {
            return [null, 'enregistrement impossible'];
        }
        $fa['historique'] = [['quand' => $maintenant->format('c'), 'quoi' => 'emise']];
        return [$fa, ''];
    });
}

/** Enregistre un paiement (etat complet, pas un increment). [facture, erreur, code HTTP]. */
function tsena_adm_payer(string $numero, mixed $p): array
{
    return tsena_adm_sous_verrou('factures', function () use ($numero, $p): array {
        $toutes = tsena_adm_factures();
        if (!isset($toutes[$numero])) {
            return [null, 'facture introuvable', 404];
        }
        $fa = $toutes[$numero];
        if (($fa['statut'] ?? '') === 'annulee') {
            return [null, 'facture annulee : aucun paiement possible', 409];
        }
        [$paiement, $err] = tsena_adm_normaliser_paiement($p, (int)$fa['total']);
        if ($paiement === null) {
            return [null, $err, 400];
        }
        $quand = tsena_adm_maintenant()->format('c');
        if (!tsena_journal('factures', 'registre.jsonl', ['quoi' => 'paiement', 'quand' => $quand, 'numero' => $numero, 'paiement' => $paiement])) {
            return [null, 'enregistrement impossible', 500];
        }
        return [tsena_adm_factures()[$numero], '', 200];
    });
}

function tsena_adm_annuler(string $numero, string $motif): array
{
    if (mb_strlen($motif) < 3) {
        return [null, "motif d'annulation manquant", 400];
    }
    return tsena_adm_sous_verrou('factures', function () use ($numero, $motif): array {
        $toutes = tsena_adm_factures();
        if (!isset($toutes[$numero])) {
            return [null, 'facture introuvable', 404];
        }
        if (($toutes[$numero]['statut'] ?? '') === 'annulee') {
            return [null, 'facture deja annulee', 409];
        }
        $quand = tsena_adm_maintenant()->format('c');
        if (!tsena_journal('factures', 'registre.jsonl', ['quoi' => 'annulee', 'quand' => $quand, 'numero' => $numero, 'motif' => $motif])) {
            return [null, 'enregistrement impossible', 500];
        }
        return [tsena_adm_factures()[$numero], '', 200];
    });
}

/** Chiffres des factures : mois en cours, et reste du sur toutes les factures non annulees. */
function tsena_adm_resume_factures(): array
{
    $mois = tsena_adm_maintenant()->format('Y-m');
    $toutes = tsena_adm_factures();
    $r = ['mois' => $mois, 'nombre_mois' => 0, 'facture_mois' => 0, 'encaisse_mois' => 0, 'reste_du' => 0, 'a_relancer' => 0, 'nombre_total' => 0,
          'prochain' => tsena_adm_prochain_numero($toutes, tsena_adm_maintenant()->format('Y'))];
    foreach ($toutes as $fa) {
        if (($fa['statut'] ?? '') === 'annulee') {
            continue;
        }
        $total = (int)($fa['total'] ?? 0);
        $paye = (int)($fa['paiement']['montant_paye'] ?? 0);
        $r['nombre_total']++;
        if (str_starts_with((string)($fa['date'] ?? ''), $mois)) {
            $r['nombre_mois']++;
            $r['facture_mois'] += $total;
            $r['encaisse_mois'] += $paye;
        }
        if ($total > $paye) {
            $r['reste_du'] += $total - $paye;
            $r['a_relancer']++;
        }
    }
    return $r;
}

/**
 * Signature manuscrite d'Andry (01/12/2026), en data: URL, ou null si elle n'est pas posee.
 * Rangee HORS de la racine web, a cote de config.php (<home>/.tsena-secrets/signature.png, posee
 * par `outils/console_admin.py --poser-signature`) : seule la console d'un appareil reconnu la lit.
 * Jamais dans public/ ni dans le depot (PUBLIC).
 */
function tsena_adm_signature(): ?string
{
    $f = tsena_home() . '/.tsena-secrets/signature.png';
    if (!is_file($f) || filesize($f) > 600000) {
        return null;
    }
    $png = (string)@file_get_contents($f);
    if (strncmp($png, "\x89PNG\r\n\x1a\n", 8) !== 0) {
        return null;
    }
    return 'data:image/png;base64,' . base64_encode($png);
}

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques d'audience
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Evenements d'audience entre deux instants. Les fichiers sont nommes au jour du SERVEUR
 * (date() d'evenement.php) : on lit un jour de marge de chaque cote, puis on filtre sur
 * l'horodatage de chaque ligne, converti a l'heure de Madagascar.
 */
function tsena_adm_evenements(DateTimeImmutable $debut, DateTimeImmutable $fin): array
{
    $dossier = tsena_dossier_donnees() . '/evenements';
    $tz_serveur = new DateTimeZone(date_default_timezone_get());
    $jour = $debut->setTimezone($tz_serveur)->setTime(0, 0)->modify('-1 day');
    $dernier = $fin->setTimezone($tz_serveur)->modify('+1 day');
    $tz = tsena_adm_tz();
    $res = [];
    while ($jour <= $dernier) {
        foreach (tsena_adm_lire_jsonl($dossier . '/' . $jour->format('Y-m-d') . '.jsonl') as $e) {
            $q = date_create_immutable((string)($e['q'] ?? ''));
            if ($q === false || $q < $debut || $q > $fin) {
                continue;
            }
            $e['_quand'] = $q->setTimezone($tz);
            $res[] = $e;
        }
        $jour = $jour->modify('+1 day');
    }
    return $res;
}

/** Regroupe les provenances : m.facebook.com, l.facebook.com… → Facebook. */
function tsena_adm_provenance(string $r): string
{
    if ($r === '') {
        return 'Accès direct ou application';
    }
    $r = strtolower($r);
    $groupes = [
        'Facebook' => '/(^|\.)(facebook\.com|fb\.com|fb\.me)$/',
        'Messenger' => '/(^|\.)messenger\.com$/',
        'Instagram' => '/(^|\.)instagram\.com$/',
        'Google' => '/(^|\.)google\.[a-z.]+$/',
        'WhatsApp' => '/(^|\.)whatsapp\.(com|net)$/',
        'Bing' => '/(^|\.)bing\.com$/',
        'TikTok' => '/(^|\.)tiktok\.com$/',
        'YouTube' => '/(^|\.)youtube\.com$/',
    ];
    foreach ($groupes as $nom => $motif) {
        if (preg_match($motif, $r)) {
            return $nom;
        }
    }
    return $r;
}

function tsena_adm_top(array $compte, int $n): array
{
    arsort($compte);
    $out = [];
    foreach (array_slice($compte, 0, $n, true) as $cle => $v) {
        $out[] = ['cle' => (string)$cle, 'n' => $v];
    }
    return $out;
}

function tsena_adm_stats(int $jours): array
{
    $maintenant = tsena_adm_maintenant();
    $debut = $maintenant->setTime(0, 0)->modify('-' . ($jours - 1) . ' days');
    $debut_prec = $debut->modify('-' . $jours . ' days');
    $aujourdhui = $maintenant->format('Y-m-d');
    $seuil_present = $maintenant->modify('-5 minutes');

    $par_jour = [];
    for ($i = 0; $i < $jours; $i++) {
        $par_jour[$debut->modify("+{$i} days")->format('Y-m-d')] = ['visiteurs' => [], 'pages' => 0, 'demandes' => 0];
    }
    $heures = array_fill(0, 24, 0);
    $pages = $produits = $provenances = $campagnes = $appareils = $langues = $evenements = $erreurs = [];
    $visites_fiche = $presents = $visites_prec = [];
    $pages_prec = 0;
    $evenements_prec = [];

    foreach (tsena_adm_evenements($debut_prec, $maintenant) as $e) {
        /** @var DateTimeImmutable $q */
        $q = $e['_quand'];
        $jour = $q->format('Y-m-d');
        $visite = $jour . '|' . (string)($e['v'] ?? '');
        $t = (string)($e['t'] ?? '');
        if ($q < $debut) {
            if ($t === 'page') {
                $visites_prec[$visite] = true;
                $pages_prec++;
            } elseif ($t === 'evt') {
                $n = (string)($e['n'] ?? '?');
                $evenements_prec[$n] = ($evenements_prec[$n] ?? 0) + 1;
            }
            continue;
        }
        if ($q >= $seuil_present) {
            $presents[(string)($e['v'] ?? '')] = true;
        }
        if ($t === 'page') {
            $p = (string)($e['p'] ?? '?');
            if (isset($par_jour[$jour])) {
                $par_jour[$jour]['visiteurs'][(string)($e['v'] ?? '')] = true;
                $par_jour[$jour]['pages']++;
            }
            $heures[(int)$q->format('G')]++;
            $pages[$p] = ($pages[$p] ?? 0) + 1;
            if (preg_match('#^/imprimantes/([a-z0-9-]+)$#', $p, $m)) {
                $produits[$m[1]] = ($produits[$m[1]] ?? 0) + 1;
                $visites_fiche[$visite] = true;
            }
            $prov = tsena_adm_provenance((string)($e['r'] ?? ''));
            $provenances[$prov] = ($provenances[$prov] ?? 0) + 1;
            $us = (string)($e['us'] ?? '');
            $uc = (string)($e['uc'] ?? '');
            if ($us !== '' || $uc !== '') {
                $k = trim($us . ($uc !== '' ? ' · ' . $uc : ''));
                $campagnes[$k] = ($campagnes[$k] ?? 0) + 1;
            }
            $a = (string)($e['a'] ?? '?');
            $appareils[$a] = ($appareils[$a] ?? 0) + 1;
            $l = strtolower(substr((string)($e['l'] ?? ''), 0, 2));
            if ($l !== '') {
                $langues[$l] = ($langues[$l] ?? 0) + 1;
            }
        } elseif ($t === 'evt') {
            $n = (string)($e['n'] ?? '?');
            $evenements[$n] = ($evenements[$n] ?? 0) + 1;
        } elseif ($t === 'err') {
            $k = (string)($e['m'] ?? '?') . ' @ ' . (string)($e['p'] ?? '');
            $erreurs[$k] = ($erreurs[$k] ?? 0) + 1;
        }
    }

    $demandes = 0;
    $demandes_prec = 0;
    $demandes_par_type = [];
    foreach (tsena_adm_leads($debut_prec) as $x) {
        if ($x['_quand'] < $debut) {
            $demandes_prec++;
            continue;
        }
        $demandes++;
        $type = (string)($x['type'] ?? '?');
        $demandes_par_type[$type] = ($demandes_par_type[$type] ?? 0) + 1;
        $j = $x['_quand']->setTimezone(tsena_adm_tz())->format('Y-m-d');
        if (isset($par_jour[$j])) {
            $par_jour[$j]['demandes']++;
        }
    }

    $contacts = fn(array $ev) => ($ev['clic_appel'] ?? 0) + ($ev['clic_whatsapp'] ?? 0) + ($ev['clic_messenger'] ?? 0);
    $serie = [];
    $visites = 0;
    $pages_total = 0;
    foreach ($par_jour as $j => $v) {
        $serie[] = ['jour' => $j, 'visiteurs' => count($v['visiteurs']), 'pages' => $v['pages'], 'demandes' => $v['demandes']];
        $visites += count($v['visiteurs']);
        $pages_total += $v['pages'];
    }
    $premier_appareil = '';
    foreach (tsena_adm_lire_json(tsena_adm_fichier_appareils()) as $a) {
        $c = is_array($a) ? (string)($a['cree_le'] ?? '') : '';
        if ($c !== '' && ($premier_appareil === '' || $c < $premier_appareil)) {
            $premier_appareil = $c;
        }
    }

    return [
        'jours' => $jours,
        'genere_le' => $maintenant->format('c'),
        'fuseau' => TSENA_ADM_TZ,
        'en_ce_moment' => count($presents),
        'aujourdhui' => [
            'visiteurs' => count($par_jour[$aujourdhui]['visiteurs'] ?? []),
            'pages' => $par_jour[$aujourdhui]['pages'] ?? 0,
        ],
        'periode' => [
            'visites' => $visites,
            'pages' => $pages_total,
            'demandes' => $demandes,
            'contacts' => $contacts($evenements),
            'devis_pdf' => $evenements['devis_pdf'] ?? 0,
        ],
        'precedente' => [
            'visites' => count($visites_prec),
            'pages' => $pages_prec,
            'demandes' => $demandes_prec,
            'contacts' => $contacts($evenements_prec),
            'devis_pdf' => $evenements_prec['devis_pdf'] ?? 0,
        ],
        'parcours' => [
            'visites' => $visites,
            'fiche' => count($visites_fiche),
            'devis_pdf' => $evenements['devis_pdf'] ?? 0,
            'contacts' => $contacts($evenements),
            'demandes' => $demandes,
        ],
        'par_jour' => $serie,
        'heures' => $heures,
        'pages' => tsena_adm_top($pages, 12),
        'produits' => tsena_adm_top($produits, 12),
        'provenances' => tsena_adm_top($provenances, 10),
        'campagnes' => tsena_adm_top($campagnes, 10),
        'appareils' => tsena_adm_top($appareils, 5),
        'langues' => tsena_adm_top($langues, 5),
        'evenements' => tsena_adm_top($evenements, 20),
        'erreurs' => tsena_adm_top($erreurs, 10),
        'demandes_par_type' => tsena_adm_top($demandes_par_type, 5),
        'factures' => tsena_adm_resume_factures(),
        'admin_exclu_depuis' => $premier_appareil,
    ];
}

/** Petit resume pour le bandeau du site : leger, lu a chaque page par l'appareil reconnu. */
function tsena_adm_resume_bandeau(): array
{
    $maintenant = tsena_adm_maintenant();
    $visiteurs = [];
    $presents = [];
    $seuil = $maintenant->modify('-5 minutes');
    foreach (tsena_adm_evenements($maintenant->setTime(0, 0), $maintenant) as $e) {
        if (($e['t'] ?? '') === 'page') {
            $visiteurs[(string)($e['v'] ?? '')] = true;
        }
        if ($e['_quand'] >= $seuil) {
            $presents[(string)($e['v'] ?? '')] = true;
        }
    }
    return [
        'visiteurs_aujourdhui' => count($visiteurs),
        'en_ce_moment' => count($presents),
        // meme fenetre que la liste de la console (Demandes.tsx lit 180 jours)
        'demandes_a_traiter' => tsena_adm_demandes_a_traiter(180),
    ];
}
