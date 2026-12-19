import { renderHome } from './home.js';
import { destroyRoom, renderRoom } from './room.js';
import { getAuthToken, getName } from './storage.js';

function showHome() {
  destroyRoom();
  document.body.classList.remove('room-mode');
  document.getElementById('room').hidden = true;
  document.getElementById('gul-stage').hidden = true;
  renderHome();
}

async function showRoom(code) {
  if (!getAuthToken() || !getName()) {
    sessionStorage.setItem('bi:pendingRoom', code);
    location.hash = '#/';
    return;
  }
  document.getElementById('login').hidden = true;
  document.getElementById('lobby').hidden = true;
  document.getElementById('room').hidden = false;
  document.body.classList.add('room-mode');
  await renderRoom(code);
}

function route() {
  const match = (location.hash || '#/').match(/^#\/room\/([A-Za-z0-9]{6})\/?$/);
  if (match) {
    showRoom(match[1].toUpperCase());
    return;
  }
  showHome();
}

window.addEventListener('hashchange', route);
route();
