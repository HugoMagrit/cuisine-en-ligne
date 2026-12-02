"""Test de bout en bout de CuisineEnLigne avec le faux Supabase (tests/mock-server.mjs, vraie base SQL dans PGlite)."""
import os, re, sys, tempfile
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('BASE', 'http://localhost:8930/')
SHOTS = os.environ.get('SHOTS', tempfile.gettempdir())
errors, checks = [], []

def check(cond, label):
    checks.append(bool(cond)); print(('OK   ' if cond else 'ÉCHEC'), label)

def jpeg(path):
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (2000, 1500), (180, 120, 60)); ImageDraw.Draw(im).ellipse((500, 300, 1500, 1200), fill=(240, 230, 200)); im.save(path, quality=90)

def signup_login(page, email, name):
    page.get_by_role('button', name='Pas encore de compte ? Créer un compte').click()
    page.get_by_label('Ton prénom').fill(name)
    page.get_by_label('Adresse e-mail').fill(email)
    page.get_by_label('Mot de passe', exact=True).fill('motdepasse-solide')
    page.get_by_label('Confirme le mot de passe').fill('motdepasse-solide')
    page.get_by_role('button', name='Créer mon compte').click()
    expect(page.get_by_text('Vérifie tes e-mails')).to_be_visible()
    page.get_by_role('button', name="J'ai confirmé, me connecter").click()
    page.get_by_label('Adresse e-mail').fill(email)
    page.get_by_label('Mot de passe', exact=True).fill('motdepasse-solide')
    page.get_by_role('button', name='Se connecter').click()

with sync_playwright() as p:
    b = p.chromium.launch()
    def new_page(mobile=False):
        ctx = b.new_context(viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 900}, is_mobile=mobile, has_touch=mobile)
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' else None)
        return pg

    hugo = new_page()
    hugo.goto(BASE)
    expect(hugo.get_by_role('heading', name='Connexion')).to_be_visible()
    hugo.get_by_label('Adresse e-mail').fill('hugo@test.fr'); hugo.get_by_label('Mot de passe', exact=True).fill('mauvais-mdp')
    hugo.get_by_role('button', name='Se connecter').click()
    check(hugo.get_by_text('E-mail ou mot de passe incorrect.').is_visible() or hugo.wait_for_selector('.form-error'), 'Mauvais mot de passe : message en français')
    hugo.screenshot(path=f'{SHOTS}/w_connexion.png')
    signup_login(hugo, 'hugo@test.fr', 'Hugo')
    expect(hugo.get_by_role('heading', name='Bienvenue !')).to_be_visible()
    hugo.screenshot(path=f'{SHOTS}/w_bienvenue.png')
    hugo.get_by_role('button', name='Créer', exact=True).click()
    expect(hugo.locator('.invite-code')).to_be_visible()
    code = hugo.locator('.invite-code').inner_text().strip()
    check(re.fullmatch(r'[A-Z2-9]{5}-[A-Z2-9]{5}', code), f"Salle créée, code d'invitation {code}")
    hugo.screenshot(path=f'{SHOTS}/w_salle.png', full_page=True)
    hugo.goto(BASE + '#/accueil'); hugo.wait_for_selector('.recipe-card')
    check(hugo.locator('.recipe-card').count() == 48, '48 recettes intégrées visibles')
    # planifier
    hugo.goto(BASE + '#/recette?id=b_pad-thai'); hugo.get_by_role('button', name='Planifier').click()
    hugo.locator('.plan-day').nth(0).locator('.slot-btn').nth(1).click()
    # recette perso avec photo
    jpeg(f'{SHOTS}/plat.jpg')
    hugo.goto(BASE + '#/editeur')
    hugo.get_by_label('Nom de la recette').fill('Gratin de maman')
    hugo.get_by_label('Ingrédient', exact=True).first.fill('coquillettes'); hugo.get_by_label('Quantité').first.fill('250')
    hugo.get_by_label('Étape 1').fill('Cuire et gratiner.')
    with hugo.expect_file_chooser() as fc: hugo.get_by_role('button', name='Ajouter une photo').click()
    fc.value.set_files(f'{SHOTS}/plat.jpg')
    hugo.wait_for_selector('.editor .visual.has-photo img')
    hugo.get_by_role('button', name='Ajouter la recette').click()
    expect(hugo.get_by_role('heading', name='Gratin de maman')).to_be_visible()
    hugo.wait_for_selector('.recipe-top .has-photo img')
    check(True, 'Recette perso avec photo enregistrée')
    hugo.wait_for_timeout(1500)

    # Léa : lien d'invitation sans compte
    lea = new_page(mobile=True)
    lea.goto(BASE + '#/rejoindre?code=' + code)
    signup_login(lea, 'lea@test.fr', 'Léa')
    expect(lea.get_by_role('heading', name='Invitation')).to_be_visible()
    check(lea.get_by_label("Code d'invitation").input_value().replace('-', '') == code.replace('-', ''), "Après inscription, le code du lien est repris")
    lea.get_by_role('button', name='Rejoindre').click()
    lea.wait_for_selector('.recipe-card')
    lea.goto(BASE + '#/accueil?cat=mine')
    lea.wait_for_selector('.recipe-card .has-photo img', timeout=8000)
    check(True, 'Léa voit la recette perso de Hugo avec sa photo')
    lea.screenshot(path=f'{SHOTS}/w_lea_mes_recettes.png')
    lea.goto(BASE + '#/planning'); lea.wait_for_selector(".meal-chip:has-text('Pad thaï')", timeout=8000)
    check(True, 'Léa voit le planning de la salle')
    lea.screenshot(path=f'{SHOTS}/w_lea_planning.png', full_page=True)
    lea.goto(BASE + '#/courses'); lea.wait_for_selector('.shop-line')
    lea.locator('.shop-line input').first.click()
    lea.wait_for_timeout(1500)
    lea.screenshot(path=f'{SHOTS}/w_lea_courses.png', full_page=True)

    # Hugo voit la case cochée après rechargement, et la liste des membres
    hugo.goto(BASE + '#/courses'); hugo.reload(); hugo.wait_for_selector('.shop-line')
    hugo.wait_for_timeout(1200)
    check(hugo.locator('.shop-line.done').count() >= 1, 'Hugo voit la case cochée par Léa')
    hugo.goto(BASE + '#/salles'); hugo.locator('.list a.list-item').first.click()
    expect(hugo.get_by_text('Léa')).to_be_visible()
    check(True, 'Hugo voit Léa dans les membres')

    # Max, sans invitation : aucune salle
    mx = new_page()
    mx.goto(BASE); signup_login(mx, 'max@test.fr', 'Max')
    expect(mx.get_by_role('heading', name='Bienvenue !')).to_be_visible()
    mx.get_by_label("Code d'invitation").fill('ABCDE-FGHJK'); mx.get_by_role('button', name='Rejoindre').click()
    expect(mx.get_by_text("Code d'invitation inconnu")).to_be_visible()
    check(True, 'Code inconnu refusé')

    # Hugo retire Léa ; Léa est prévenue à la synchro suivante
    hugo.get_by_role('button', name='Retirer').click()
    hugo.locator('.sheet').get_by_role('button', name='Retirer').click()
    hugo.wait_for_timeout(800)
    lea.goto(BASE + '#/accueil'); lea.reload()
    lea.wait_for_timeout(2500)
    check(lea.get_by_role('heading', name='Bienvenue !').is_visible(), "Léa retirée : elle n'a plus accès à la salle")
    # déconnexion efface les copies locales
    hugo.goto(BASE + '#/reglages'); hugo.get_by_role('button', name='Se déconnecter').click()
    expect(hugo.get_by_role('heading', name='Connexion')).to_be_visible()
    keys = hugo.evaluate("Object.keys(localStorage).filter(k => k.startsWith('cuisine.room.'))")
    check(keys == [], 'Déconnexion : plus de données de salle dans le navigateur')
    b.close()

for e in errors: print('ERREUR', e)
print(f"\n{sum(checks)}/{len(checks)} vérifications" + (f", {len(errors)} erreurs JS" if errors else ''))
sys.exit(0 if all(checks) and not errors else 1)
