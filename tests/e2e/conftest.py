"""Banc bout en bout du site Tsena Imprimante (pytest + Playwright).

Deux cibles :
  - par defaut, dist/ servi localement avec les MEMES regles que .htaccess
    (/faq -> faq/index.html, inconnu -> 404.html en 404, /api/* -> faux serveur) ;
  - `--base-url https://tsenaimprimante.fonenako.mg` pour la production. Dans ce
    cas les formulaires remplissent le champ piege (site_web) : le serveur repond
    « ok » sans rien enregistrer, aucune fausse demande n'atteint Andry.

Agent utilisateur realiste obligatoire : o2switch renvoie une page de blocage
(HTTP 429, « tiger ») a un Chromium headless nu.
"""
from __future__ import annotations

import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path

import pytest

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RACINE = Path(__file__).resolve().parents[2]
DIST = RACINE / "dist"
UA = "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"


def pytest_addoption(parser):
    parser.addoption("--base-url", action="store", default="", help="URL du site a tester (vide = dist/ local)")


# Faux /api/admin.php (console, 01/12/2026) : le vrai PHP est essaye dans Docker par
# tests/php ; ici on essaie l'ECRAN. Un seul code d'appairage valable : « BON ».
FAUX_ADMIN: dict = {"appels": [], "factures": [], "traitees": set()}
COOKIE_ESSAI = "tsena_admin=essai"


PNG_ESSAI = ("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
# TSENA_SIGNATURE_ESSAI=<png> : la VRAIE signature, lue sur le PC pour regarder le PDF signe.
# Jamais copiee dans ce depot (il est PUBLIC) : le chemin vient de l'environnement.
if os.environ.get("TSENA_SIGNATURE_ESSAI"):
    import base64
    PNG_ESSAI = base64.b64encode(Path(os.environ["TSENA_SIGNATURE_ESSAI"]).read_bytes()).decode()


def _faux_admin(handler, corps: bytes):
    from datetime import datetime
    from urllib.parse import parse_qs, urlparse

    q = parse_qs(urlparse(handler.path).query)
    action = (q.get("action") or [""])[0]
    reconnu = COOKIE_ESSAI in (handler.headers.get("Cookie") or "")
    FAUX_ADMIN["appels"].append((action, reconnu))
    d = json.loads(corps or b"{}") if corps else {}
    entetes = {}
    an = datetime.now().strftime("%Y")

    def cle(*paires):
        return [{"cle": k, "n": n} for k, n in paires]

    def numero(rang):
        # comme le vrai serveur : 2026 part de FA-2026-0151 (TSENA_ADM_DEPART), les autres annees de 0001
        return "FA-%s-%04d" % (an, (150 if an == "2026" else 0) + rang)

    def resume_factures():
        fs = FAUX_ADMIN["factures"]
        return {"mois": an + "-12", "nombre_mois": len(fs), "facture_mois": sum(f["total"] for f in fs),
                "encaisse_mois": sum(f["paiement"]["montant_paye"] for f in fs), "reste_du": 0, "a_relancer": 0, "nombre_total": len(fs),
                "prochain": numero(len(fs) + 1)}

    appareil = {"id": "a1", "nom": "Chrome sur Windows", "cree_le": "2026-12-01T10:00:00+03:00"}
    if action == "appairer":
        code = d.get("code", "")
        if code == "BON":
            entetes["Set-Cookie"] = COOKIE_ESSAI + "; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=31536000"
            statut, rep = 200, {"ok": True, "appareil": appareil}
        elif code == "PERIME":
            statut, rep = 403, {"ok": False, "erreur": "code expire", "ecart_horloge_s": 120}
        else:
            statut, rep = 403, {"ok": False, "erreur": "code faux"}
    elif not reconnu:
        statut, rep = 403, {"ok": False, "erreur": "appareil non reconnu"}
    elif action == "etat":
        statut, rep = 200, {"ok": True, "appareil": appareil,
                            "resume": {"visiteurs_aujourdhui": 12, "en_ce_moment": 2, "demandes_a_traiter": 1 - len(FAUX_ADMIN["traitees"])}}
    elif action == "stats":
        j = int((q.get("jours") or ["30"])[0])
        jours = [{"jour": "%s-11-%02d" % (an, (i % 28) + 1), "visiteurs": (i * 7) % 13, "pages": (i * 11) % 31,
                  "demandes": 1 if i % 9 == 0 else 0} for i in range(j)]
        statut, rep = 200, {"ok": True, "stats": {
            "jours": j, "genere_le": datetime.now().astimezone().isoformat(), "fuseau": "Indian/Antananarivo", "en_ce_moment": 2,
            "aujourdhui": {"visiteurs": 12, "pages": 31},
            "periode": {"visites": 180, "pages": 520, "demandes": 4, "contacts": 23, "devis_pdf": 9},
            "precedente": {"visites": 150, "pages": 540, "demandes": 0, "contacts": 20, "devis_pdf": 7},
            "parcours": {"visites": 180, "fiche": 95, "devis_pdf": 9, "contacts": 23, "demandes": 4},
            "par_jour": jours,
            "heures": [0, 0, 0, 0, 0, 1, 3, 6, 9, 12, 14, 11, 15, 13, 10, 9, 8, 12, 18, 25, 31, 22, 9, 2],
            "pages": cle(("/", 210), ("/imprimantes/canon-g2470", 60), ("/comparer", 40)),
            "produits": cle(("canon-g2470", 60), ("canon-g3410", 35)),
            "provenances": cle(("Facebook", 300), ("Accès direct ou application", 150), ("Google", 70)),
            "campagnes": cle(("facebook · reel-g2470", 44)),
            "appareils": cle(("mobile", 430), ("ordinateur", 90)),
            "langues": cle(("fr", 480), ("en", 40)),
            "evenements": cle(("clic_whatsapp", 15), ("clic_appel", 8), ("devis_pdf", 9)),
            "erreurs": [], "demandes_par_type": cle(("devis", 3), ("commande", 1)),
            "factures": resume_factures(), "admin_exclu_depuis": "2026-12-01T10:00:00+03:00"}}
    elif action == "demandes":
        lead = "TS-261130-AB12"
        statut, rep = 200, {"ok": True, "demandes": [{
            "id": lead, "recu_le": "2026-11-30T14:05:00+03:00", "type": "devis", "nom": "Rasoa Essai", "telephone": "0341234567",
            "email": "", "entreprise": "Ecole Essai", "region": "Antananarivo", "sujet": "", "message": "Livraison possible samedi ?",
            "produits": [{"id": "canon-g2470", "nom": "Canon PIXMA G2470", "quantite": 2, "prix": 860000, "option": ""}],
            "livraison": "Antananarivo · Livraison locale", "total": 1730000, "page": "/", "traite": lead in FAUX_ADMIN["traitees"],
            "factures": [f["numero"] for f in FAUX_ADMIN["factures"] if f.get("source") == lead]}]}
    elif action == "demande":
        if d.get("traite"):
            FAUX_ADMIN["traitees"].add(d.get("id"))
        else:
            FAUX_ADMIN["traitees"].discard(d.get("id"))
        statut, rep = 200, {"ok": True}
    elif action == "factures":
        statut, rep = 200, {"ok": True, "factures": list(reversed(FAUX_ADMIN["factures"])), "resume": resume_factures()}
    elif action == "facture_emettre":
        f = d.get("facture") or {}
        st = sum(int(l["quantite"]) * int(l["prix_unitaire"]) for l in f.get("lignes", []))
        total = st + int((f.get("livraison") or {}).get("montant", 0)) - int(f.get("remise", 0))
        paiement = dict(f.get("paiement") or {})
        paiement["montant_paye"] = total if paiement.get("statut") == "payee" else int(paiement.get("montant_paye") or 0)
        fa = dict(f)
        fa.update({"numero": numero(len(FAUX_ADMIN["factures"]) + 1), "date": datetime.now().strftime("%Y-%m-%d"),
                   "emise_le": datetime.now().astimezone().isoformat(), "statut": "emise", "sous_total": st, "total": total,
                   "paiement": paiement})
        FAUX_ADMIN["factures"].append(fa)
        statut, rep = 200, {"ok": True, "facture": fa}
    elif action == "signature":
        # PNG de 1 x 1 pixel : assez pour que jsPDF le dessine, rien de la vraie signature
        statut, rep = 200, {"ok": True, "image": "data:image/png;base64," + PNG_ESSAI}
    elif action == "appareils":
        statut, rep = 200, {"ok": True, "appareils": [dict(appareil, navigateur="Mozilla/5.0", derniere_vue=appareil["cree_le"], courant=True)]}
    else:
        statut, rep = 400, {"ok": False, "erreur": "action inconnue (faux serveur)"}
    brut = json.dumps(rep).encode()
    handler.send_response(statut)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(brut)))
    for k, v in entetes.items():
        handler.send_header(k, v)
    handler.end_headers()
    handler.wfile.write(brut)


class _Serveur(http.server.SimpleHTTPRequestHandler):
    """Reproduit .htaccess : pre-rendu par dossier, 404 reel, API simulee."""

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(DIST), **kw)

    def log_message(self, *a):  # silence
        pass

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        corps = self.rfile.read(n) if n else b""
        if self.path.startswith("/api/admin.php"):
            return _faux_admin(self, corps)
        if self.path.startswith("/api/lead.php"):
            try:
                d = json.loads(corps or b"{}")
            except ValueError:
                d = {}
            ok = bool(d.get("nom")) and d.get("type") in ("contact", "commande", "devis")
            rep = json.dumps({"ok": ok, "id": "TS-TEST-0001"} if ok else {"ok": False, "erreur": "invalide"}).encode()
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(rep)))
            self.end_headers()
            self.wfile.write(rep)
            return
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        chemin = self.path.split("?")[0]
        if chemin == "/api/admin.php":
            return _faux_admin(self, b"")
        if chemin != "/" and chemin.endswith("/"):
            self.send_response(301)
            self.send_header("Location", chemin.rstrip("/"))
            self.end_headers()
            return
        cible = DIST / chemin.lstrip("/")
        if chemin == "/":
            return super().do_GET()
        if cible.is_dir() and (cible / "index.html").is_file():
            self.path = chemin + "/index.html"
            return super().do_GET()
        if cible.is_file():
            return super().do_GET()
        page = (DIST / "404.html").read_bytes() if (DIST / "404.html").is_file() else b"404"
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)


@pytest.fixture(scope="session")
def base_url(request):
    url = request.config.getoption("--base-url").rstrip("/")
    if url:
        yield url
        return
    if not (DIST / "index.html").is_file():
        pytest.exit("dist/ absent : lancer `npm run build` d'abord, ou passer --base-url", returncode=2)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), _Serveur)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    yield f"http://127.0.0.1:{port}"
    srv.shutdown()


@pytest.fixture(scope="session")
def en_prod(base_url):
    return base_url.startswith("https://")


@pytest.fixture(scope="session")
def navigateur():
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        yield b
        b.close()


@pytest.fixture
def page_mobile(navigateur):
    ctx = navigateur.new_context(user_agent=UA, viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", accept_downloads=True)
    page = ctx.new_page()
    page.erreurs_console = []
    page.on("console", lambda m: page.erreurs_console.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: page.erreurs_console.append(str(e)))
    yield page
    ctx.close()


@pytest.fixture
def page_bureau(navigateur):
    ctx = navigateur.new_context(user_agent=UA.replace("Mobile ", "").replace("Linux; Android 13; SM-A135F", "Windows NT 10.0; Win64; x64"), viewport={"width": 1280, "height": 800}, locale="fr-FR")
    page = ctx.new_page()
    page.erreurs_console = []
    page.on("console", lambda m: page.erreurs_console.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: page.erreurs_console.append(str(e)))
    yield page
    ctx.close()


def remplir_piege(page):
    """En production : rendre la demande inoffensive (le serveur la jette et repond ok)."""
    page.evaluate("() => { for (const i of document.querySelectorAll('input[name=site_web]')) { i.value = 'test-automatique'; i.dispatchEvent(new Event('input', {bubbles: true})); } }")


os.environ.setdefault("PYTHONIOENCODING", "utf-8")
