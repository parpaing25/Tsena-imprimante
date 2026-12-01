"""Banc de la console d'administration (public/api/admin.php) — PHP 8.1 dans Docker.

    python -m pytest tests/php -q

Le serveur PHP integre tourne dans un conteneur sur un dossier JETABLE (copie de
public/api, config.php de test sans Telegram) : rien n'ecrit en production, aucune
notification ne part. On ESSAIE les abus (code faux, expire, rejoue, autre origine,
cookie invente) et on exige le refus ; on emet des factures en parallele et on exige une
numerotation sans trou ni doublon.

Ce que ce banc ne voit pas : .htaccess (Apache seulement). Le refus de /api/_admin.php
et le cookie Secure se verifient EN LIGNE apres le deploiement.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RACINE = Path(__file__).resolve().parents[2]
CLE = secrets.token_hex(32)
IMAGE = "php:8.1-cli-alpine"
# Andry, 01/12/2026 : 2026 part de FA-2026-0151 (TSENA_ADM_DEPART dans _admin.php)
DEPART = 151 if time.strftime("%Y") == "2026" else 1


def num(rang: int) -> str:
    """Numero de la rang-ieme facture emise par le banc (1 = la premiere)."""
    return f"FA-{time.strftime('%Y')}-{DEPART + rang - 1:04d}"


def _port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def serveur():
    if shutil.which("docker") is None:
        pytest.skip("docker absent")
    tmp = Path(tempfile.mkdtemp(prefix="tsena-php-"))
    (tmp / "www").mkdir()
    shutil.copytree(RACINE / "public" / "api", tmp / "www" / "api")
    (tmp / ".tsena-secrets").mkdir()
    (tmp / ".tsena-secrets" / "config.php").write_text(
        "<?php\nreturn [\n    'cle_admin' => '" + CLE + "',\n    'cle_rapport' => 'cle-rapport-de-test-0123456789',\n];\n",
        encoding="utf-8",
    )
    port = _port_libre()
    nom = f"tsena-php-{port}"
    subprocess.run(
        ["docker", "run", "--rm", "-d", "--name", nom, "-e", "PHP_CLI_SERVER_WORKERS=4",
         "-p", f"127.0.0.1:{port}:8080", "-v", f"{tmp}:/srv", IMAGE,
         "php", "-d", "display_errors=stderr", "-S", "0.0.0.0:8080", "-t", "/srv/www"],
        check=True, capture_output=True,
    )
    base = f"http://127.0.0.1:{port}"
    for _ in range(60):
        try:
            urllib.request.urlopen(base + "/api/admin.php?action=etat", timeout=2)
        except urllib.error.HTTPError:
            break
        except OSError:
            time.sleep(0.5)
    else:
        subprocess.run(["docker", "logs", nom])
        raise RuntimeError("le serveur PHP ne repond pas")
    yield {"base": base, "dossier": tmp, "nom": nom}
    journal = subprocess.run(["docker", "logs", nom], capture_output=True, text=True)
    subprocess.run(["docker", "rm", "-f", nom], capture_output=True)
    shutil.rmtree(tmp, ignore_errors=True)
    erreurs = [l for l in (journal.stdout + journal.stderr).splitlines() if "PHP " in l and ("Warning" in l or "Fatal" in l or "Deprecated" in l or "Notice" in l)]
    assert not erreurs, "avertissements PHP pendant le banc :\n" + "\n".join(erreurs[:20])


def appel(serveur, methode, chemin, corps=None, cookie="", origine=True):
    entetes = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36"}
    donnees = None
    if corps is not None:
        donnees = json.dumps(corps).encode()
        entetes["Content-Type"] = "application/json"
    if origine:
        # En production, Host ne porte pas de port ; tsena_origine_ok() compare Host et Origin
        # tels quels : on reproduit la production plutot que d'assouplir la garde.
        entetes["Host"] = "127.0.0.1"
        entetes["Origin"] = "http://127.0.0.1"
    if cookie:
        entetes["Cookie"] = cookie
    req = urllib.request.Request(serveur["base"] + chemin, data=donnees, headers=entetes, method=methode)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            brut = r.read()
            return r.status, (json.loads(brut) if brut else {}), r.headers
    except urllib.error.HTTPError as e:
        brut = e.read()
        try:
            return e.code, json.loads(brut), e.headers
        except ValueError:
            return e.code, {"brut": brut.decode(errors="replace")}, e.headers


def code_appairage(cle=CLE, decalage=0):
    t = str(int(time.time()) + decalage)
    n = secrets.token_hex(16)
    sig = hmac.new(cle.encode(), f"appairer|{t}|{n}".encode(), hashlib.sha256).hexdigest()
    return f"{t}.{n}.{sig}"


def appairer(serveur, code=None):
    code_http, rep, entetes = appel(serveur, "POST", "/api/admin.php?action=appairer", {"code": code or code_appairage(), "nom": "PC de test"})
    assert code_http == 200, rep
    set_cookie = entetes.get("Set-Cookie", "")
    return set_cookie.split(";")[0], set_cookie


@pytest.fixture(scope="module")
def cookie(serveur):
    return appairer(serveur)[0]


FACTURE = {
    "client": {"nom": "Rakoto Jean", "telephone": "034 12 345 67", "adresse": "Analakely, Antananarivo"},
    "lignes": [
        {"produit_id": "canon-g2470", "designation": "Canon PIXMA G2470", "reference": "G2470",
         "numero_serie": "KMHA12345", "garantie": "12 mois", "quantite": 2, "prix_unitaire": 860000},
        {"designation": "Câble USB 1,5 m", "quantite": 1, "prix_unitaire": 15000},
    ],
    "livraison": {"libelle": "Livraison Analakely", "montant": 10000},
    "remise": 5000,
    "paiement": {"statut": "payee", "mode": "mvola", "reference": "MP251201.1234"},
    "total": 1,  # mensonge du navigateur : le serveur doit recalculer
}


# ── Refus ─────────────────────────────────────────────────────────────────────

def test_sans_appareil_tout_est_refuse(serveur):
    for action in ("etat", "stats", "demandes", "factures", "appareils"):
        code, rep, _ = appel(serveur, "GET", f"/api/admin.php?action={action}")
        assert code == 403 and rep["erreur"] == "appareil non reconnu", (action, code, rep)
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_emettre", {"facture": FACTURE})
    assert code == 403
    assert not (serveur["dossier"] / ".tsena-donnees" / "factures" / "registre.jsonl").exists()


def test_cookie_invente_refuse(serveur):
    code, _, _ = appel(serveur, "GET", "/api/admin.php?action=etat", cookie="tsena_admin=" + "a" * 64)
    assert code == 403


def test_bibliotheque_non_executable(serveur):
    code, _, _ = appel(serveur, "GET", "/api/_admin.php")
    assert code == 404


# ── Appairage ─────────────────────────────────────────────────────────────────

def test_appairage_autre_origine_refuse(serveur):
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=appairer", {"code": code_appairage()}, origine=False)
    assert code == 403 and rep["erreur"] == "origine refusee"


def test_appairage_code_faux_refuse(serveur):
    code, rep, entetes = appel(serveur, "POST", "/api/admin.php?action=appairer", {"code": code_appairage(cle="0" * 64)})
    assert code == 403 and rep["erreur"] == "code faux"
    assert "tsena_admin" not in (entetes.get("Set-Cookie") or "")


def test_appairage_code_expire_refuse_avec_ecart(serveur):
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=appairer", {"code": code_appairage(decalage=-400)})
    assert code == 403 and rep["erreur"] == "code expire"
    assert 390 <= rep["ecart_horloge_s"] <= 420


def test_appairage_puis_code_rejoue_refuse(serveur):
    code_ok = code_appairage()
    jeton, set_cookie = appairer(serveur, code_ok)
    attributs = set_cookie.lower()
    for attendu in ("httponly", "secure", "samesite=strict", "path=/api/", "max-age=31536000"):
        assert attendu in attributs, (attendu, set_cookie)
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=appairer", {"code": code_ok})
    assert code == 403 and rep["erreur"] == "code deja utilise"
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=etat", cookie=jeton)
    assert code == 200 and rep["appareil"]["nom"] == "PC de test"
    # l'empreinte seule est gardee, jamais le jeton
    appareils = (serveur["dossier"] / ".tsena-donnees" / "admin" / "appareils.json").read_text(encoding="utf-8")
    assert jeton.split("=", 1)[1] not in appareils


# ── Mesure : les visites d'Andry ne comptent pas ─────────────────────────────

def _lignes_evenements(serveur):
    d = serveur["dossier"] / ".tsena-donnees" / "evenements"
    return sum(len(f.read_text(encoding="utf-8").splitlines()) for f in d.glob("*.jsonl")) if d.is_dir() else 0


def test_visite_admin_non_comptee(serveur, cookie):
    avant = _lignes_evenements(serveur)
    code, _, _ = appel(serveur, "POST", "/api/evenement.php", {"t": "page", "p": "/", "r": ""}, cookie=cookie)
    assert code == 204
    assert _lignes_evenements(serveur) == avant
    code, _, _ = appel(serveur, "POST", "/api/evenement.php", {"t": "page", "p": "/imprimantes/canon-g2470", "r": "m.facebook.com", "us": "facebook", "uc": "reel-g2470"})
    assert code == 204
    assert _lignes_evenements(serveur) == avant + 1


# ── Factures ──────────────────────────────────────────────────────────────────

def emettre(serveur, cookie, facture):
    return appel(serveur, "POST", "/api/admin.php?action=facture_emettre", {"facture": facture}, cookie=cookie)


def test_facture_totaux_recalcules_et_numero(serveur, cookie):
    code, rep, _ = emettre(serveur, cookie, FACTURE)
    assert code == 200, rep
    fa = rep["facture"]
    an = time.strftime("%Y")
    assert fa["numero"] == num(1)
    assert fa["sous_total"] == 2 * 860000 + 15000
    assert fa["total"] == 2 * 860000 + 15000 + 10000 - 5000
    assert fa["paiement"]["montant_paye"] == fa["total"] and fa["paiement"]["statut"] == "payee"
    assert fa["client"]["telephone"] == "0341234567"
    assert fa["lignes"][0]["numero_serie"] == "KMHA12345"


@pytest.mark.parametrize("modif, erreur", [
    ({"client": {"nom": "R"}}, "nom du client manquant"),
    ({"lignes": []}, "aucune ligne sur la facture"),
    ({"lignes": [{"designation": "X", "quantite": "2abc", "prix_unitaire": 1000}]}, "quantite ou prix invalide"),
    ({"lignes": [{"designation": "X", "quantite": 1, "prix_unitaire": -5}]}, "quantite ou prix invalide"),
    ({"client": {"nom": "Rabe", "telephone": "0201234567"}}, "telephone invalide"),
    ({"remise": 99999999}, "remise invalide"),
    ({"paiement": {"statut": "payee"}}, "moyen de paiement manquant"),
    ({"paiement": {"statut": "acompte", "mode": "especes", "montant_paye": 0}}, "l'acompte"),
    ({"paiement": {"statut": "rembourse"}}, "statut de paiement inconnu"),
])
def test_facture_invalide_ne_consomme_pas_de_numero(serveur, cookie, modif, erreur):
    code, rep, _ = emettre(serveur, cookie, {**FACTURE, **modif})
    assert code == 400 and erreur in rep["erreur"], rep


def test_numerotation_sans_trou_apres_refus(serveur, cookie):
    code, rep, _ = emettre(serveur, cookie, {**FACTURE, "paiement": {"statut": "a_payer"}})
    assert code == 200
    assert rep["facture"]["numero"] == num(2), rep["facture"]["numero"]


def test_numerotation_concurrente_sans_doublon(serveur, cookie):
    numeros, erreurs = [], []

    def un():
        code, rep, _ = emettre(serveur, cookie, {**FACTURE, "paiement": {"statut": "a_payer"}})
        (numeros if code == 200 else erreurs).append(rep.get("facture", {}).get("numero") or rep)

    fils = [threading.Thread(target=un) for _ in range(8)]
    for f in fils:
        f.start()
    for f in fils:
        f.join()
    assert not erreurs, erreurs
    suffixes = sorted(int(n.rsplit("-", 1)[1]) for n in numeros)
    assert suffixes == list(range(DEPART + 2, DEPART + 10)), suffixes


def test_paiement_puis_annulation(serveur, cookie):
    num_ = num(2)
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_paiement",
                         {"numero": num_, "paiement": {"statut": "acompte", "mode": "especes", "montant_paye": 500000}}, cookie=cookie)
    assert code == 200 and rep["facture"]["paiement"]["montant_paye"] == 500000, rep
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_annuler", {"numero": num_, "motif": "x"}, cookie=cookie)
    assert code == 400  # motif trop court
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_annuler", {"numero": num_, "motif": "erreur de client"}, cookie=cookie)
    assert code == 200 and rep["facture"]["statut"] == "annulee"
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_paiement",
                         {"numero": num_, "paiement": {"statut": "payee", "mode": "mvola"}}, cookie=cookie)
    assert code == 409
    code, rep, _ = appel(serveur, "POST", "/api/admin.php?action=facture_annuler", {"numero": num_, "motif": "encore"}, cookie=cookie)
    assert code == 409
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=factures", cookie=cookie)
    assert code == 200
    par_num = {f["numero"]: f for f in rep["factures"]}
    assert par_num[num_]["statut"] == "annulee" and len(par_num[num_]["historique"]) == 3
    # le numero annule reste au registre : la suivante ne le reprend pas
    code, rep2, _ = emettre(serveur, cookie, FACTURE)
    assert rep2["facture"]["numero"] == num(11)
    assert rep["resume"]["nombre_total"] == 9  # 10 emises, une annulee


def test_registre_en_ajout_seul(serveur):
    lignes = (serveur["dossier"] / ".tsena-donnees" / "factures" / "registre.jsonl").read_text(encoding="utf-8").splitlines()
    quoi = [json.loads(l)["quoi"] for l in lignes]
    assert quoi.count("emise") == 11 and quoi.count("paiement") == 1 and quoi.count("annulee") == 1


# ── Demandes et statistiques ─────────────────────────────────────────────────

def test_demande_visible_et_marquee(serveur, cookie):
    code, rep, _ = appel(serveur, "POST", "/api/lead.php", {"type": "devis", "nom": "Rasoa Test", "telephone": "0331234567",
                                                             "produits": [{"id": "canon-g2470", "nom": "Canon PIXMA G2470", "quantite": 1, "prix": 860000}], "total": 860000})
    assert code == 200, rep
    lead = rep["id"]
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=etat", cookie=cookie)
    a_traiter = rep["resume"]["demandes_a_traiter"]
    assert a_traiter >= 1
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=demandes", cookie=cookie)
    d = next(x for x in rep["demandes"] if x["id"] == lead)
    assert d["telephone"] == "0331234567" and d["traite"] is False and "visiteur" not in d
    code, _, _ = appel(serveur, "POST", "/api/admin.php?action=demande", {"id": lead, "traite": True}, cookie=cookie)
    assert code == 200
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=etat", cookie=cookie)
    assert rep["resume"]["demandes_a_traiter"] == a_traiter - 1
    code, rep, _ = emettre(serveur, cookie, {**FACTURE, "source": lead})
    num = rep["facture"]["numero"]
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=demandes", cookie=cookie)
    assert next(x for x in rep["demandes"] if x["id"] == lead)["factures"] == [num]


def test_stats(serveur, cookie):
    for p in ("/", "/imprimantes/canon-g2470", "/comparer"):
        appel(serveur, "POST", "/api/evenement.php", {"t": "page", "p": p, "r": "l.facebook.com"})
    appel(serveur, "POST", "/api/evenement.php", {"t": "evt", "n": "clic_whatsapp", "p": "/"})
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=stats&jours=7", cookie=cookie)
    assert code == 200, rep
    s = rep["stats"]
    assert len(s["par_jour"]) == 7 and len(s["heures"]) == 24
    assert s["aujourdhui"]["pages"] >= 4 and s["aujourdhui"]["visiteurs"] == 1
    assert s["parcours"]["fiche"] == 1 and s["periode"]["contacts"] == 1
    assert s["provenances"][0]["cle"] == "Facebook"
    assert {"cle": "canon-g2470", "n": 2} in s["produits"]
    assert s["factures"]["nombre_mois"] >= 1 and s["admin_exclu_depuis"]


# ── Signature d'Andry (hors racine web, lue par la console seulement) ──────────

PNG_1PX = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def test_signature_absente_puis_posee(serveur, cookie):
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=signature", cookie=cookie)
    assert code == 200 and rep["image"] is None
    (serveur["dossier"] / ".tsena-secrets" / "signature.png").write_bytes(PNG_1PX)
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=signature", cookie=cookie)
    assert code == 200 and rep["image"].startswith("data:image/png;base64,iVBORw0KGgo")
    code, _, _ = appel(serveur, "GET", "/api/admin.php?action=signature")
    assert code == 403
    (serveur["dossier"] / ".tsena-secrets" / "signature.png").write_bytes(b"<?php echo 1;")
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=signature", cookie=cookie)
    assert rep["image"] is None, "un fichier qui n'est pas un PNG ne doit jamais partir"


def test_signee_retenue_avec_la_facture(serveur, cookie):
    code, rep, _ = emettre(serveur, cookie, {**FACTURE, "signee": True})
    assert code == 200 and rep["facture"]["signee"] is True
    code, rep, _ = emettre(serveur, cookie, {**FACTURE, "signee": "oui"})
    assert rep["facture"]["signee"] is False, "seul le booleen true signe"
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=factures", cookie=cookie)
    assert rep["resume"]["prochain"] == num(15)


# ── Oublier un appareil ───────────────────────────────────────────────────────

def test_oublier_ce_navigateur(serveur):
    jeton, _ = appairer(serveur)
    code, rep, _ = appel(serveur, "GET", "/api/admin.php?action=appareils", cookie=jeton)
    courant = next(a for a in rep["appareils"] if a["courant"])
    assert "empreinte" not in courant
    code, rep, entetes = appel(serveur, "POST", "/api/admin.php?action=appareil_retirer", {"id": courant["id"]}, cookie=jeton)
    assert code == 200
    assert "tsena_admin=deleted" in (entetes.get("Set-Cookie") or "") or "max-age=0" in (entetes.get("Set-Cookie") or "").lower()
    code, _, _ = appel(serveur, "GET", "/api/admin.php?action=etat", cookie=jeton)
    assert code == 403
