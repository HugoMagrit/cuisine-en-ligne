// Connexion : e-mail + mot de passe, création de compte (avec confirmation par e-mail),
// mot de passe oublié et choix d'un nouveau mot de passe.

import { html, Icon, Field, useState } from './core.js';
import * as cloud from '../cloud.js';
import { BrandMark } from './settings.js';

function PasswordField({ label, value, onInput, autocomplete, error, hint }) {
  const [show, setShow] = useState(false);
  return html`<${Field} label=${label} error=${error} hint=${hint}>${(fid) => html`<div class="pw-wrap">
    <input id=${fid} class="input" type=${show ? 'text' : 'password'} autocomplete=${autocomplete} required minlength="8" value=${value}
      onInput=${(e) => onInput(e.currentTarget.value)} />
    <button class="icon-btn sm" type="button" aria-label=${show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} onClick=${() => setShow(!show)}>
      <${Icon} name=${show ? 'eye-off' : 'eye'} size=${18} /></button></div>`}</${Field}>`;
}

export function AuthScreen({ mode: initial = 'login', onDone }) {
  const [mode, setMode] = useState(initial);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  const go = (m) => { setMode(m); setErr(''); setInfo(''); };
  const run = async (fn) => {
    setBusy(true); setErr(''); setInfo('');
    try { await fn(); } catch (e) { setErr(e.message || String(e)); } finally { setBusy(false); }
  };

  const submit = (e) => {
    e.preventDefault();
    if (mode === 'login') run(() => cloud.signIn(email, password));
    else if (mode === 'signup') {
      if (password.length < 8) { setErr('Mot de passe trop court : 8 caractères au minimum.'); return; }
      if (password !== password2) { setErr('Les deux mots de passe ne sont pas identiques.'); return; }
      run(async () => {
        const r = await cloud.signUp(email, password, name);
        if (r.needsConfirmation) go('sent');
      });
    } else if (mode === 'forgot') run(async () => { await cloud.sendReset(email); setInfo('E-mail envoyé : clique sur le lien reçu pour choisir un nouveau mot de passe.'); });
    else if (mode === 'reset') {
      if (password.length < 8) { setErr('Mot de passe trop court : 8 caractères au minimum.'); return; }
      if (password !== password2) { setErr('Les deux mots de passe ne sont pas identiques.'); return; }
      run(async () => { await cloud.updatePassword(password); onDone?.(); });
    }
  };

  const titles = { login: 'Connexion', signup: 'Créer un compte', forgot: 'Mot de passe oublié', reset: 'Nouveau mot de passe', sent: 'Vérifie tes e-mails' };

  return html`<div class="onboard">
    <div class="onboard-card">
      <div class="row" style="gap:12px"><${BrandMark} size=${44} /><div><div class="brand-name" style="font-size:22px">CuisineEnLigne</div>
        <div class="small muted">Recettes, planning des repas et courses, partagés</div></div></div>
      <div class="panel panel-pad stack">
        <h1 class="h2" style="margin:0">${titles[mode]}</h1>
        ${mode === 'sent' ? html`
          <p style="margin:0">Un e-mail de confirmation a été envoyé à <b>${email}</b>. Clique sur le lien qu'il contient : tu reviendras ici, connecté.</p>
          <p class="small muted" style="margin:0">Rien reçu après quelques minutes ? Regarde dans les indésirables.</p>
          ${info ? html`<div class="banner"><${Icon} name="circle-check" /><div>${info}</div></div>` : null}
          ${err ? html`<div class="form-error" role="alert">${err}</div>` : null}
          <div class="row wrap">
            <button class="btn secondary" type="button" disabled=${busy} onClick=${() => run(async () => { await cloud.resendConfirmation(email); setInfo('E-mail renvoyé.'); })}>Renvoyer l'e-mail</button>
            <button class="btn ghost" type="button" onClick=${() => go('login')}>J'ai confirmé, me connecter</button>
          </div>`
        : html`<form class="stack" onSubmit=${submit}>
          ${mode === 'signup' ? html`<${Field} label="Ton prénom (visible par les membres de tes salles)">${(fid) => html`<input id=${fid} class="input" autocomplete="given-name"
            maxlength="60" required value=${name} onInput=${(e) => setName(e.currentTarget.value)} />`}</${Field}>` : null}
          ${mode !== 'reset' ? html`<${Field} label="Adresse e-mail">${(fid) => html`<input id=${fid} class="input" type="email" autocomplete="email" required
            inputmode="email" autocapitalize="off" spellcheck="false" value=${email} onInput=${(e) => setEmail(e.currentTarget.value)} />`}</${Field}>` : null}
          ${mode === 'login' ? html`<${PasswordField} label="Mot de passe" value=${password} onInput=${setPassword} autocomplete="current-password" />` : null}
          ${mode === 'signup' || mode === 'reset' ? html`
            <${PasswordField} label=${mode === 'reset' ? 'Nouveau mot de passe' : 'Mot de passe'} value=${password} onInput=${setPassword} autocomplete="new-password"
              hint="8 caractères au minimum" />
            <${PasswordField} label="Confirme le mot de passe" value=${password2} onInput=${setPassword2} autocomplete="new-password" />` : null}
          ${err ? html`<div class="form-error" role="alert">${err}</div>` : null}
          ${info ? html`<div class="banner"><${Icon} name="circle-check" /><div>${info}</div></div>` : null}
          <button class="btn primary block" type="submit" disabled=${busy}>
            ${busy ? 'Un instant…' : { login: 'Se connecter', signup: 'Créer mon compte', forgot: 'Envoyer le lien', reset: 'Enregistrer' }[mode]}</button>
        </form>
        <div class="auth-links">
          ${mode === 'login' ? html`<button class="link-btn" type="button" onClick=${() => go('signup')}>Pas encore de compte ? Créer un compte</button>
            <button class="link-btn" type="button" onClick=${() => go('forgot')}>Mot de passe oublié ?</button>` : null}
          ${mode === 'signup' || mode === 'forgot' ? html`<button class="link-btn" type="button" onClick=${() => go('login')}>J'ai déjà un compte : me connecter</button>` : null}
        </div>`}
      </div>
      <p class="tiny muted" style="margin:0;text-align:center">Connexion chiffrée (HTTPS). Tes données ne sont visibles que par les membres de tes salles.</p>
    </div>
  </div>`;
}

export function ConfigMissing() {
  return html`<div class="onboard"><div class="onboard-card"><div class="panel panel-pad stack">
    <h1 class="h2" style="margin:0">Configuration manquante</h1>
    <p style="margin:0">Renseigne l'adresse et la clé publique du projet Supabase dans <code>js/config.js</code>.</p>
  </div></div></div>`;
}
