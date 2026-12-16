import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import axios from 'axios';
import '@fontsource-variable/inter';
import './index.css'
import './theme.css'
import App from './App.jsx'
import { AuthProvider } from './AuthContext.jsx'

axios.defaults.headers.common['Bypass-Tunnel-Reminder'] = 'true';

/* signed session: send the token with every API call; a 401 means the session is gone, so back to sign-in */
const grlToken = () => { try { return (JSON.parse(localStorage.getItem('grlhood_user') || 'null') || {}).token || ''; } catch (e) { return ''; } };
const grlSignOut = () => { try { localStorage.removeItem('grlhood_user'); } catch (e) {} window.location.reload(); };
axios.interceptors.request.use((cfg) => { const t = grlToken(); if (t) cfg.headers = Object.assign({}, cfg.headers, { Authorization: 'Bearer ' + t }); return cfg; });
axios.interceptors.response.use((r) => r, (err) => {
  const st = err && err.response && err.response.status, url = (err && err.config && err.config.url) || '';
  if (st === 401 && !/\/api\/login/.test(url) && grlToken()) grlSignOut();
  return Promise.reject(err);
});
const grlFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  if (/(^|\/)api\//.test(url) && !/^https?:\/\/(?!grlhood-dashboard)/.test(url)) {
    const t = grlToken();
    if (t) { init = Object.assign({}, init); const h = new Headers((init && init.headers) || (typeof input !== 'string' && input.headers) || {}); if (!h.has('Authorization')) h.set('Authorization', 'Bearer ' + t); init.headers = h; }
    return grlFetch(input, init).then((r) => { if (r.status === 401 && !/\/api\/login/.test(url) && t) grlSignOut(); return r; });
  }
  return grlFetch(input, init);
};

// Apply persisted theme before first paint (default: dark)
document.documentElement.setAttribute('data-theme', localStorage.getItem('grlhood_theme') || 'light');

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)
