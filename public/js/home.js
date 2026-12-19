import { createRoom, getMe, getRoom, login, logout } from './api.js';
import { showGulWelcome } from './gul.js';
import {
  clearAuth,
  getAuthToken,
  getName,
  isAdmin,
  isAdminName,
  isGulName,
  setAuth,
  setToken,
} from './storage.js';

let bound = false;

function showError(node, message) {
  node.hidden = !message;
  node.textContent = message || '';
}

function paintNav() {
  const nav = document.getElementById('nav-user');
  const loggedIn = Boolean(getAuthToken() && getName());
  nav.hidden = !loggedIn;
  document.getElementById('nav-name').textContent = getName();
  document.getElementById('nav-role').hidden = !isAdmin();
}

function showLogin() {
  document.getElementById('login').hidden = false;
  document.getElementById('lobby').hidden = true;
  paintNav();
}

function showLobby() {
  document.getElementById('login').hidden = true;
  document.getElementById('lobby').hidden = false;
  document.getElementById('create-panel').hidden = !isAdmin();
  document.getElementById('lobby-lede').textContent = isAdmin()
    ? 'Odayı sen açarsın. Davetliler kodla katılır, filmi birlikte izlersiniz.'
    : 'Sana verilen oda kodunu yaz. Yönetici başlatınca herkes aynı karede olur.';
  paintNav();
}

async function afterLogin(result) {
  setAuth(result);
  if (result.welcome === 'gul' || isGulName(result.name)) {
    await showGulWelcome();
  }
  const pending = sessionStorage.getItem('bi:pendingRoom');
  if (pending) {
    sessionStorage.removeItem('bi:pendingRoom');
    location.hash = `#/room/${pending}`;
    return;
  }
  showLobby();
}

export async function renderHome() {
  const stored = sessionStorage.getItem('bi:homeError');
  const banner = document.getElementById('home-error');
  if (stored) {
    sessionStorage.removeItem('bi:homeError');
    banner.hidden = false;
    banner.textContent = stored;
  } else {
    banner.hidden = true;
  }

  if (!bound) {
    bound = true;
    const loginForm = document.getElementById('login-form');
    const nameInput = document.getElementById('login-name');
    const passwordWrap = document.getElementById('password-wrap');
    const passwordInput = document.getElementById('login-password');
    const createForm = document.getElementById('create-form');
    const joinForm = document.getElementById('join-form');

    nameInput.addEventListener('input', () => {
      const admin = isAdminName(nameInput.value);
      passwordWrap.hidden = !admin;
      passwordInput.required = admin;
      if (!admin) passwordInput.value = '';
    });

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const error = document.getElementById('login-error');
      const button = loginForm.querySelector('button[type="submit"]');
      const name = nameInput.value.trim();
      const password = passwordInput.value;
      showError(error, '');
      if (isAdminName(name) && !password) {
        passwordWrap.hidden = false;
        passwordInput.required = true;
        passwordInput.focus();
        showError(error, 'Yönetici şifresi gerekli.');
        return;
      }
      button.disabled = true;
      try {
        const result = await login({ name, password });
        passwordInput.value = '';
        await afterLogin(result);
      } catch (err) {
        if (err.needsPassword) {
          passwordWrap.hidden = false;
          passwordInput.required = true;
        }
        showError(error, err.message);
      } finally {
        button.disabled = false;
      }
    });

    createForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const error = document.getElementById('create-error');
      const button = createForm.querySelector('button[type="submit"]');
      const title = document.getElementById('create-title').value.trim();
      const videoUrl = document.getElementById('create-url').value.trim();
      showError(error, '');
      button.disabled = true;
      try {
        const room = await createRoom({ title, videoUrl });
        setToken(room.code, room.adminToken);
        location.hash = `#/room/${room.code}`;
      } catch (err) {
        showError(error, err.message);
      } finally {
        button.disabled = false;
      }
    });

    joinForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const error = document.getElementById('join-error');
      const button = joinForm.querySelector('button[type="submit"]');
      const code = document.getElementById('join-code').value.trim().toUpperCase();
      showError(error, '');
      button.disabled = true;
      try {
        await getRoom(code);
        location.hash = `#/room/${code}`;
      } catch (err) {
        showError(error, err.message);
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await logout();
      clearAuth();
      location.hash = '#/';
      showLogin();
    });
  }

  const me = await getMe();
  if (!me) {
    clearAuth();
    showLogin();
    const saved = getName();
    if (saved) document.getElementById('login-name').value = saved;
    return;
  }

  setAuth({ name: me.name, token: getAuthToken(), isAdmin: me.isAdmin });
  const pending = sessionStorage.getItem('bi:pendingRoom');
  if (pending) {
    sessionStorage.removeItem('bi:pendingRoom');
    location.hash = `#/room/${pending}`;
    return;
  }
  showLobby();
}
