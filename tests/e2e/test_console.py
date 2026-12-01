"""Console d'administration (01/12/2026) — l'ÉCRAN, contre le faux /api/admin.php de conftest.

Le serveur PHP lui-même (refus, appairage, numérotation) est essayé dans Docker par
tests/php/test_admin_php.py. Ces cas-ci ne tournent qu'en local (--base-url vide) : en
production il n'y a pas de faux serveur, et aucune facture d'essai ne doit y naître.

    TSENA_CAPTURES=<dossier>  → enregistre les captures et le PDF pour les regarder.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

from conftest import FAUX_ADMIN, UA

CAPTURES = Path(os.environ["TSENA_CAPTURES"]) if os.environ.get("TSENA_CAPTURES") else None


@pytest.fixture(autouse=True)
def _local_seulement(en_prod):
    if en_prod:
        pytest.skip("console : banc local seulement (faux serveur)")


def _capture(page, nom):
    if CAPTURES:
        CAPTURES.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(CAPTURES / nom), full_page=True)


def _contexte(navigateur, largeur, hauteur, mobile=False):
    ua = UA if mobile else UA.replace("Mobile ", "").replace("Linux; Android 13; SM-A135F", "Windows NT 10.0; Win64; x64")
    ctx = navigateur.new_context(user_agent=ua, viewport={"width": largeur, "height": hauteur}, is_mobile=mobile, has_touch=mobile,
                                 locale="fr-FR", accept_downloads=True)
    page = ctx.new_page()
    page.erreurs_console = []
    page.on("console", lambda m: page.erreurs_console.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: page.erreurs_console.append(str(e)))
    return ctx, page


def _appairer(page, base_url):
    page.goto(base_url + "/console#appairer=BON")
    page.get_by_role("heading", name="Console", exact=True).wait_for()
    page.get_by_text("Ce navigateur est reconnu").wait_for()


def _erreurs_utiles(page):
    # le 403 attendu de /api/admin.php (navigateur pas encore reconnu) n'est pas une erreur du site
    return [e for e in page.erreurs_console if "403" not in e]


def test_visiteur_ni_bandeau_ni_appel_ni_code_console(navigateur, base_url):
    ctx, page = _contexte(navigateur, 390, 844, mobile=True)
    requetes = []
    page.on("request", lambda r: requetes.append(r.url))
    page.goto(base_url + "/")
    page.wait_for_load_state("networkidle")
    page.goto(base_url + "/faq")
    page.wait_for_load_state("networkidle")
    assert page.get_by_role("region", name="Console admin").count() == 0
    assert not [u for u in requetes if "/api/admin.php" in u], "un visiteur ne doit jamais appeler la console"
    assert not [u for u in requetes if re.search(r"/assets/Console-[\w-]+\.js", u)], "le code de la console ne doit pas être chargé"
    ctx.close()


def test_console_reservee_sans_appareil(navigateur, base_url):
    ctx, page = _contexte(navigateur, 390, 844, mobile=True)
    page.goto(base_url + "/console")
    page.get_by_role("heading", name="Console réservée").wait_for()
    assert page.locator('meta[name="robots"]').first.get_attribute("content").startswith("noindex")
    assert page.get_by_role("tab").count() == 0
    _capture(page, "console-reservee-390.png")
    ctx.close()


def test_lien_expire_explique(navigateur, base_url):
    ctx, page = _contexte(navigateur, 390, 844, mobile=True)
    page.goto(base_url + "/console#appairer=PERIME")
    page.get_by_role("heading", name="Console réservée").wait_for()
    assert "5 minutes" in page.get_by_role("alert").inner_text()
    assert "appairer" not in page.url, "le code ne doit pas rester dans la barre d'adresse"
    ctx.close()


def test_appairage_puis_bandeau_sur_le_site(navigateur, base_url):
    ctx, page = _contexte(navigateur, 1366, 768)
    _appairer(page, base_url)
    assert page.url.endswith("/console"), page.url
    page.goto(base_url + "/")
    bandeau = page.get_by_role("region", name="Console admin")
    bandeau.wait_for()
    assert "12 visiteurs aujourd'hui" in bandeau.inner_text()
    _capture(page, "bandeau-accueil-1366.png")
    bandeau.get_by_role("link", name="Console").click()
    page.get_by_role("tab", name="Tableau de bord").wait_for()
    page.get_by_role("heading", name="Visiteurs par jour").wait_for()
    page.get_by_role("heading", name="Imprimantes les plus regardées").wait_for()
    assert page.get_by_text("Canon PIXMA G2470").count() >= 1, "les fiches doivent porter le nom du produit"
    page.wait_for_timeout(400)
    _capture(page, "tableau-1366.png")
    assert _erreurs_utiles(page) == []
    ctx.close()


def test_facture_depuis_une_demande(navigateur, base_url, tmp_path):
    FAUX_ADMIN["factures"].clear()
    ctx, page = _contexte(navigateur, 1366, 768)
    _appairer(page, base_url)
    page.get_by_role("tab", name=re.compile("^Demandes")).click()
    carte = page.get_by_role("listitem").filter(has_text="Rasoa Essai")
    carte.get_by_role("button", name="Faire la facture").click()

    page.get_by_role("heading", name="Nouvelle facture").wait_for()
    assert page.get_by_label("Nom *").input_value() == "Rasoa Essai"
    assert page.get_by_label("Signer la facture avec ma signature").is_checked(), "signée par défaut"
    ligne = page.get_by_role("listitem", name="Ligne 1")
    assert ligne.get_by_label("Désignation *").input_value() == "Canon PIXMA G2470"
    assert ligne.get_by_label("Quantité").input_value() == "2"
    ligne.get_by_label("N° de série").fill("KMHA11111, KMHA22222")
    ligne.get_by_label("Garantie").fill("12 mois")
    page.get_by_label("Livraison (Ar)").fill("10000")
    page.get_by_role("radio", name="Payée").click()
    page.get_by_label("Moyen").select_option("mvola")
    page.get_by_label("Référence (n° de transaction)").fill("MP251201.0001")
    _capture(page, "editeur-1366.png")

    with page.expect_download() as apercu:
        page.get_by_role("button", name="Aperçu PDF").click()
    assert apercu.value.suggested_filename.startswith("Apercu-facture-Rasoa")
    assert not FAUX_ADMIN["factures"], "l'aperçu ne doit pas émettre de facture"

    page.get_by_role("button", name="Émettre la facture").click()
    dialogue = page.get_by_role("alertdialog")
    assert "1 730 000 Ar" in dialogue.inner_text()
    assert "avec votre signature" in dialogue.inner_text()
    assert re.search(r"FA-\d{4}-0(151|001)", dialogue.inner_text()), "le numéro qui sera pris doit être annoncé"
    dialogue.get_by_role("button", name="Émettre").click()

    panneau = page.get_by_role("region", name=re.compile(r"Facture FA-\d{4}-0(151|001) émise"))
    panneau.wait_for()
    assert "1 730 000 Ar" in panneau.inner_text()
    emise = FAUX_ADMIN["factures"][0]
    assert emise["source"] == "TS-261130-AB12" and emise["lignes"][0]["numero_serie"] == "KMHA11111, KMHA22222"

    with page.expect_download() as pdf:
        panneau.get_by_role("button", name="PDF").click()
    nom = pdf.value.suggested_filename
    assert re.fullmatch(r"Facture-FA-\d{4}-0(151|001)-Rasoa-Essai\.pdf", nom), nom
    cible = (CAPTURES or tmp_path) / nom
    pdf.value.save_as(str(cible))
    assert cible.stat().st_size > 20000
    # logo + QR + signature : trois images (sans signature, il n'y en a que deux)
    assert cible.read_bytes().count(b"/Subtype /Image") >= 3, "la signature doit être dessinée"
    assert b"Garantie : 12 mois" in cible.read_bytes(), "la garantie saisie sur la ligne doit figurer"
    assert b"Garantie constructeur" not in cible.read_bytes()

    with page.expect_popup() as wa, page.expect_download():
        panneau.get_by_role("button", name="WhatsApp").click()
    assert "phone=261341234567" in wa.value.url
    wa.value.close()
    assert "glissez-le" in panneau.inner_text()
    _capture(page, "facture-emise-1366.png")
    assert _erreurs_utiles(page) == []
    ctx.close()


def test_facture_sans_garantie_ne_promet_aucune_garantie(navigateur, base_url):
    # Andry, 01/12/2026 : « les imprimantes avec kit ne sont pas garanties ». La FA-2026-0151
    # (Canon TS3640, kit inclus) affichait « Garantie constructeur applicable » par defaut.
    FAUX_ADMIN["factures"].clear()
    ctx, page = _contexte(navigateur, 1366, 768)
    _appairer(page, base_url)
    page.get_by_role("tab", name="Factures").click()
    page.get_by_role("button", name="Nouvelle facture").click()
    page.get_by_role("heading", name="Nouvelle facture").wait_for()
    page.get_by_label("Nom *").fill("Client Essai Kit")  # aucun « garantie » dans les donnees d'essai
    ligne = page.get_by_role("listitem", name="Ligne 1")
    ligne.get_by_label("Désignation *").fill("Canon PIXMA TS3640 avec kit")
    ligne.get_by_label("Prix unitaire (Ar)").fill("490000")
    with page.expect_download() as apercu:
        page.get_by_role("button", name="Aperçu PDF").click()
    octets = Path(apercu.value.path()).read_bytes()
    if CAPTURES:
        apercu.value.save_as(str(CAPTURES / "apercu-sans-garantie.pdf"))
    assert b"arantie" not in octets, "aucune garantie ne doit apparaitre si aucune ligne n'en porte"
    assert b"preuve d'achat" in octets
    assert not FAUX_ADMIN["factures"], "l'aperçu ne doit pas émettre de facture"
    ctx.close()


@pytest.mark.parametrize("onglet", ["Tableau de bord", "Factures"])
def test_console_au_telephone_sans_debordement(navigateur, base_url, onglet):
    ctx, page = _contexte(navigateur, 390, 844, mobile=True)
    _appairer(page, base_url)
    page.get_by_role("tab", name=onglet).click()
    if onglet == "Factures":
        page.get_by_role("button", name="Nouvelle facture").click()
        page.get_by_role("heading", name="Nouvelle facture").wait_for()
    page.wait_for_timeout(500)
    largeur = page.evaluate("() => document.documentElement.scrollWidth")
    assert largeur <= 390, f"débordement horizontal : {largeur} px"
    _capture(page, f"console-{onglet.split()[0].lower()}-390.png")
    ctx.close()
