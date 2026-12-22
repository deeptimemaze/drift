'use strict';
// ---------------------------------------------------------------- Dropbox
// Sign-in happens on Dropbox's own page (OAuth with PKCE, no secret). The app only gets its own folder:
// Dropbox → Apps → <the Dropbox app's name>. Files are ordinary WAV, MP3 and CSV files, not encrypted,
// so any other program can open them.
//   /Takes/   recorded performances (.wav) and their movement (.csv)
//   /Sounds/  sounds recorded with the microphone
//   /Music/   music and video files you keep; put files here yourself to open them in Drift
//   /settings.json   your saved settings
const DBX_KEY_BUILTIN = 'tr789ux63q22xvo';   // the app key from dropbox.com/developers/apps (public, not a secret)

// The Android app signs in through Chrome and the same redirect address. Its sign-ins are marked with "app." in
// their state, and this page sends them back to the app (scheme drift://auth).
const DBX_PAGE = 'https://deeptimemaze.github.io/drift/', DBX_APP = 'io.github.deeptimemaze.drift';

const Dbx = (() => {
  const inApp = !!window.DriftNative;
  const API = 'https://api.dropboxapi.com', CONTENT = 'https://content.dropboxapi.com';
  const key = () => DBX_KEY_BUILTIN || localStorage.getItem('drift-dbx-key') || '';
  const redirect = () => inApp ? DBX_PAGE : location.origin + location.pathname.replace(/index\.html$/, '');
  const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rnd = () => b64(crypto.getRandomValues(new Uint8Array(48)));
  let auth = null;

  async function connect() {
    const v = rnd(), state = (inApp ? 'app.' : '') + rnd(), ch = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
    await DB.set('kv', 'pkce', {v, state});
    location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({client_id: key(), response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', token_access_type: 'offline', state, redirect_uri: redirect()});
  }
  async function token(params) {
    const r = await fetch(API + '/oauth2/token', {method: 'POST', body: new URLSearchParams({client_id: key(), ...params})}), j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || 'Dropbox sign-in failed.'); e.gone = j.error === 'invalid_grant'; throw e; }
    return j;
  }
  const until = j => Date.now() + (j.expires_in - 120) * 1000;
  // On opening: restores the sign-in, or finishes one that just came back from Dropbox. True right after signing in.
  async function init() {
    auth = await DB.get('kv', 'auth') || null;
    const q = new URLSearchParams(location.search);
    if (!q.has('state')) return false;
    history.replaceState(null, '', location.pathname);
    if (!inApp && q.get('state').startsWith('app.')) throw Object.assign(new Error('Dropbox said yes. Go back to the Drift app to finish.'), {back: `intent://auth?${q}#Intent;scheme=drift;package=${DBX_APP};end`});
    const p = await DB.get('kv', 'pkce'); await DB.del('kv', 'pkce');
    if (!p || p.state !== q.get('state')) throw new Error('That Dropbox sign-in had expired. Try again.');
    if (!q.get('code')) throw new Error('Dropbox was not connected.');
    const j = await token({grant_type: 'authorization_code', code: q.get('code'), code_verifier: p.v, redirect_uri: redirect()});
    auth = {refresh: j.refresh_token, access: j.access_token, exp: until(j)}; await DB.set('kv', 'auth', auth);
    return true;
  }
  async function bearer(force) {
    if (!auth) throw new Error('Dropbox is not connected.');
    if (force || Date.now() > auth.exp) {
      try { const j = await token({grant_type: 'refresh_token', refresh_token: auth.refresh}); auth.access = j.access_token; auth.exp = until(j); await DB.set('kv', 'auth', auth); }
      catch (e) { if (e.gone) { await forget(); throw new Error('Dropbox needs you to connect again.'); } throw e; }
    }
    return auth.access;
  }
  const headerJSON = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const scopeMsg = t => `Your Dropbox app lacks the permission ${(t.match(/"required_scope":\s*"([^"]+)/) || [])[1] || 'files.content.write'}. Turn it on under Permissions there, then disconnect and connect again here.`;
  async function call(path, arg, {data, down} = {}) {
    for (let i = 0, renewed = false; ; i++) {
      const h = {Authorization: 'Bearer ' + await bearer(false)}; let url = API, body;
      if (data || down) { url = CONTENT; h['Dropbox-API-Arg'] = headerJSON(arg); if (data) { h['Content-Type'] = 'application/octet-stream'; body = data; } }
      else if (arg) { h['Content-Type'] = 'application/json'; body = JSON.stringify(arg); }
      const r = await fetch(url + '/2/' + path, {method: 'POST', headers: h, body});
      if (r.ok) return down ? r.blob() : r.json();
      const t = await r.text();
      if (/missing_scope/.test(t)) throw new Error(scopeMsg(t));
      if (r.status === 401 && !renewed) { renewed = true; await bearer(true); continue; }
      if (r.status === 429 && i < 4) { await new Promise(s => setTimeout(s, 1000 * (+r.headers.get('Retry-After') || 2))); continue; }
      const e = new Error(/insufficient_space/.test(t) ? 'Your Dropbox is full.' : `Dropbox answered with an error (${r.status}).`); e.missing = /not_found/.test(t); throw e;
    }
  }
  async function forget() { auth = null; await DB.del('kv', 'auth'); }
  return {
    init, connect, key, redirect, on: () => !!auth,
    async off() { try { await call('auth/token/revoke', null); } catch (e) {} await forget(); },
    up: (path, data, replace) => call('files/upload', {path, mode: replace ? 'overwrite' : 'add', autorename: !replace, mute: true}, {data}),
    down: path => call('files/download', {path}, {down: true}),
    async list() {
      let r = await call('files/list_folder', {path: '', recursive: true}); const a = [...r.entries];
      while (r.has_more) { r = await call('files/list_folder/continue', {cursor: r.cursor}); a.push(...r.entries); }
      return a.filter(x => x['.tag'] === 'file' && /\.(wav|mp3|mp4|m4a|aac|ogg|opus|flac|webm)$/i.test(x.name));
    }
  };
})();
