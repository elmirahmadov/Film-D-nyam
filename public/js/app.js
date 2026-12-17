import { renderHome } from './home.js';
import { destroyRoom, renderRoom } from './room.js';

function showHome() {
  destroyRoom();
  document.body.classList.remove('room-mode');
  document.getElementById('room').hidden = true;
  document.getElementById('home').hidden = false;
  renderHome();
}

async function showRoom(code) {
  document.getElementById('home').hidden = true;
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
