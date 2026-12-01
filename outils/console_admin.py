#!/usr/bin/env python3
"""Console d'administration de tsenaimprimante.fonenako.mg — faire reconnaitre un navigateur de ce PC.

    python outils/console_admin.py               # ouvre /console dans le navigateur par defaut et le fait reconnaitre
    python outils/console_admin.py --lien        # affiche un lien d'enregistrement (5 min, une fois) pour un autre appareil
    python outils/console_admin.py --poser-cle   # cree la cle sur ce PC (si absente) et la pose dans config.php du serveur
    python outils/console_admin.py --verifier    # compare la cle du PC et celle du serveur (empreintes seulement)

La cle vit dans ~/.tsena-secrets/cle_admin.txt, JAMAIS dans ce depot (il est PUBLIC), et dans
<home>/.tsena-secrets/config.php sur o2switch (entree 'cle_admin'). Le navigateur ne la recoit
jamais : il recoit un code signe HMAC-SHA256, valable 5 minutes et utilisable une fois
(voir public/api/_admin.php). Aucune commande de ce script n'affiche la cle.

--poser-cle ecrit en production : sauvegarde de config.php dans
~/.fonenako-releases/tsena/config-sauvegardes/ AVANT, controle de syntaxe PHP (Docker) avant
l'envoi, envoi sous un autre nom puis renommage, relecture octet par octet, puis appel en ligne.
"""
from __future__ import annotations

import argparse
import ftplib
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from datetime import datetime
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SITE = "https://tsenaimprimante.fonenako.mg"
FICHIER_CLE = Path.home() / ".tsena-secrets" / "cle_admin.txt"
CONFIG_DISTANT = ".tsena-secrets/config.php"
SAUVEGARDES = Path.home() / ".fonenako-releases" / "tsena" / "config-sauvegardes"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
IMAGE_PHP = "php:8.1-cli-alpine"


def empreinte(cle: str) -> str:
    return hashlib.sha256(cle.encode()).hexdigest()[:12]


def cle_locale(obligatoire: bool = True) -> str:
    if FICHIER_CLE.is_file():
        cle = FICHIER_CLE.read_text(encoding="utf-8").strip()
        if re.fullmatch(r"[0-9a-f]{64}", cle):
            return cle
        sys.exit(f"cle illisible dans {FICHIER_CLE} (64 caracteres hexadecimaux attendus)")
    if obligatoire:
        sys.exit(f"cle absente : {FICHIER_CLE}\nLancer d'abord : python outils/console_admin.py --poser-cle")
    return ""


def code_appairage(cle: str) -> str:
    t = str(int(time.time()))
    n = secrets.token_hex(16)
    sig = hmac.new(cle.encode(), f"appairer|{t}|{n}".encode(), hashlib.sha256).hexdigest()
    return f"{t}.{n}.{sig}"


def lien(cle: str) -> str:
    return f"{SITE}/console#appairer={code_appairage(cle)}"


# ── FTP (memes identifiants et meme controle TLS que ~/.deploy-sites/ftp_deploy_atomique.py) ──

def identifiants() -> tuple[str, str, str]:
    env = Path.home() / ".fonenako-secrets" / "ftp.env"
    repli = Path.home() / ".deploy-sites" / "ftp_deploy.py"
    source = env if env.is_file() else repli
    if not source.is_file():
        sys.exit("identifiants FTP introuvables (~/.fonenako-secrets/ftp.env ou ~/.deploy-sites/ftp_deploy.py)")
    texte = source.read_text(encoding="utf-8-sig")
    valeurs = []
    for nom in ("HOST", "USER", "PASS"):
        m = re.search(nom + r'\s*=\s*"([^"]+)"', texte)
        if not m:
            sys.exit(f"{nom} absent de {source}")
        valeurs.append(m.group(1))
    return valeurs[0], valeurs[1], valeurs[2]


def connecter() -> ftplib.FTP_TLS:
    hote, utilisateur, mdp = identifiants()
    ctx = ssl.create_default_context()
    ctx.check_hostname = False          # le certificat porte *.o2switch.net, pas l'hote FTP du compte
    ctx.verify_mode = ssl.CERT_REQUIRED  # la chaine de confiance reste verifiee
    ftp = ftplib.FTP_TLS(hote, timeout=60, context=ctx)
    ftp.auth()
    cert = ftp.sock.getpeercert()
    noms = [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"]
    noms += [v for rdn in cert.get("subject", ()) for k, v in rdn if k == "commonName"]
    if not any(n == "o2switch.net" or n.endswith(".o2switch.net") for n in noms):
        raise ssl.SSLError(f"certificat FTP inattendu : {noms[:3]}")
    ftp.login(utilisateur, mdp)
    ftp.prot_p()
    ftp.set_pasv(True)
    return ftp


def lire_distant(ftp: ftplib.FTP_TLS, chemin: str) -> bytes:
    tampon = io.BytesIO()
    ftp.retrbinary(f"RETR {chemin}", tampon.write)
    return tampon.getvalue()


def cle_dans_config(contenu: str) -> str | None:
    m = re.search(r"""['"]cle_admin['"]\s*=>\s*['"]([^'"]*)['"]""", contenu)
    return m.group(1) if m else None


def inserer_cle(texte: str, cle: str) -> str:
    """Pose (ou remplace) 'cle_admin' dans le tableau rendu par config.php, sans toucher au reste."""
    if cle_dans_config(texte) is not None:
        return re.sub(r"""(['"]cle_admin['"]\s*=>\s*['"])[^'"]*(['"])""", lambda m: m.group(1) + cle + m.group(2), texte, count=1)
    fin = max(texte.rfind("];"), texte.rfind(");"))
    if fin < 0 or not re.search(r"return\s*(\[|array\s*\()", texte):
        sys.exit("config.php n'a pas la forme « return [ ... ]; » attendue : rien n'est envoye")
    ligne = f"    // Console d'administration (01/12/2026) : meme cle que ~/.tsena-secrets/cle_admin.txt du PC\n    'cle_admin' => '{cle}',\n"
    avant_fin = texte[:fin].rstrip()
    if not avant_fin.endswith((",", "[", "(")):
        avant_fin += ","
    return avant_fin + "\n" + ligne + texte[fin:]


def controler_php(contenu: bytes) -> None:
    """php -l + inclusion dans un conteneur jetable : un config.php casse ferait tomber TOUT le site (devis, mesure)."""
    if shutil.which("docker") is None:
        sys.exit("docker absent : impossible de controler la syntaxe PHP avant l'envoi, rien n'est envoye")
    script = (
        "cat > /tmp/c.php && php -l /tmp/c.php >/dev/null && "
        "php -r '$c = include \"/tmp/c.php\"; echo (is_array($c) && strlen($c[\"cle_admin\"] ?? \"\") === 64) ? \"OK\" : \"KO\";'"
    )
    r = subprocess.run(["docker", "run", "--rm", "-i", IMAGE_PHP, "sh", "-c", script], input=contenu, capture_output=True, timeout=180)
    sortie = r.stdout.decode(errors="replace").strip()
    if r.returncode != 0 or not sortie.endswith("OK"):
        sys.exit("le nouveau config.php ne passe pas le controle PHP : rien n'est envoye.\n" + r.stderr.decode(errors="replace")[-600:])


def appel_en_ligne() -> tuple[int, dict]:
    req = urllib.request.Request(f"{SITE}/api/admin.php?action=etat", headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}


def poser_cle() -> int:
    cle = cle_locale(obligatoire=False)
    if not cle:
        cle = secrets.token_hex(32)
        FICHIER_CLE.parent.mkdir(parents=True, exist_ok=True)
        FICHIER_CLE.write_text(cle + "\n", encoding="utf-8")
        print(f"cle creee sur ce PC : {FICHIER_CLE} (empreinte {empreinte(cle)})")
    else:
        print(f"cle du PC reprise : empreinte {empreinte(cle)}")

    ftp = connecter()
    try:
        avant = lire_distant(ftp, CONFIG_DISTANT)
        SAUVEGARDES.mkdir(parents=True, exist_ok=True)
        sauvegarde = SAUVEGARDES / f"config-{datetime.now():%Y%m%d-%H%M%S}.php"
        sauvegarde.write_bytes(avant)
        print(f"sauvegarde de config.php : {sauvegarde} ({len(avant)} octets)")

        texte = avant.decode("utf-8")
        existante = cle_dans_config(texte)
        if existante == cle:
            print("le serveur a deja cette cle : rien a envoyer")
        else:
            if existante is not None:
                print(f"le serveur avait une autre cle (empreinte {empreinte(existante)}) : remplacee")
            donnees = inserer_cle(texte, cle).encode("utf-8")
            controler_php(donnees)
            temporaire = CONFIG_DISTANT + ".nouveau"
            ftp.storbinary(f"STOR {temporaire}", io.BytesIO(donnees))
            try:
                ftp.sendcmd(f"SITE CHMOD 600 {temporaire}")
            except ftplib.error_perm:
                pass
            ftp.rename(temporaire, CONFIG_DISTANT)
            relu = lire_distant(ftp, CONFIG_DISTANT)
            if relu != donnees:
                ftp.storbinary(f"STOR {CONFIG_DISTANT}", io.BytesIO(avant))
                sys.exit("relecture differente de l'envoi : l'ancien config.php a ete remis")
            print(f"config.php envoye et relu ({len(relu)} octets, cle d'empreinte {empreinte(cle)})")
    finally:
        try:
            ftp.quit()
        except Exception:
            pass

    code, rep = appel_en_ligne()
    if code == 403 and rep.get("erreur") == "appareil non reconnu":
        print("en ligne : /api/admin.php repond 403 « appareil non reconnu » — config.php est lu sans erreur")
        return 0
    if code == 404:
        print("en ligne : /api/admin.php absent (404) — deployer le site, puis relancer --verifier")
        return 0
    print(f"ATTENTION en ligne : HTTP {code} {rep} — verifier le site (devis, formulaires) tout de suite")
    return 1


def verifier() -> int:
    cle = cle_locale()
    ftp = connecter()
    try:
        texte = lire_distant(ftp, CONFIG_DISTANT).decode("utf-8")
    finally:
        ftp.quit()
    distante = cle_dans_config(texte)
    if distante is None:
        print("le serveur n'a PAS de cle_admin : lancer --poser-cle")
        return 1
    print(f"PC {empreinte(cle)} · serveur {empreinte(distante)} → {'identiques' if hmac.compare_digest(cle, distante) else 'DIFFERENTES'}")
    code, rep = appel_en_ligne()
    print(f"en ligne : /api/admin.php?action=etat → HTTP {code} {rep.get('erreur', '')}")
    return 0 if hmac.compare_digest(cle, distante) and code == 403 else 1


def main() -> int:
    ap = argparse.ArgumentParser(description="Console d'administration Tsena : reconnaitre un navigateur de ce PC.")
    groupe = ap.add_mutually_exclusive_group()
    groupe.add_argument("--lien", action="store_true", help="afficher un lien d'enregistrement (5 min, une fois)")
    groupe.add_argument("--poser-cle", action="store_true", help="creer la cle (si absente) et la poser sur le serveur")
    groupe.add_argument("--verifier", action="store_true", help="comparer la cle du PC et celle du serveur")
    a = ap.parse_args()
    if a.poser_cle:
        return poser_cle()
    if a.verifier:
        return verifier()
    cle = cle_locale()
    if a.lien:
        print("Lien valable 5 minutes, pour UN appareil :")
        print(lien(cle))
        return 0
    print("Ouverture de la console de Tsena Imprimante dans le navigateur…")
    print("Ce navigateur sera reconnu pour un an : le bandeau « Console » apparaitra sur le site.")
    webbrowser.open(lien(cle))
    return 0


if __name__ == "__main__":
    sys.exit(main())
