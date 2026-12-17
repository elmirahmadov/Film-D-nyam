import { createRoom, getRoom } from './api.js';
import { getName, setName, setToken } from './storage.js';

let bound = false;

function showError(node, message) {
  node.hidden = !message;
  node.textContent = message || '';
}

export function renderHome() {
  const stored = sessionStorage.getItem('bi:homeError');
  const banner = document.getElementById('home-error');
  if (stored) {
    sessionStorage.removeItem('bi:homeError');
    banner.hidden = false;
    banner.textContent = stored;
  }

  const savedName = getName();
  document.getElementById('create-name').value = document.getElementById('create-name').value || savedName;
  document.getElementById('join-name').value = document.getElementById('join-name').value || savedName;

  if (bound) return;
  bound = true;

  const createForm = document.getElementById('create-form');
  const joinForm = document.getElementById('join-form');

  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      for (const item of document.querySelectorAll('.tab')) {
        const on = item === tab;
        item.classList.toggle('is-on', on);
        item.setAttribute('aria-selected', String(on));
      }
      const creating = tab.dataset.tab === 'create';
      createForm.hidden = !creating;
      joinForm.hidden = creating;
      banner.hidden = true;
    });
  }

  createForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = document.getElementById('create-error');
    const button = createForm.querySelector('button[type="submit"]');
    const name = document.getElementById('create-name').value.trim();
    const title = document.getElementById('create-title').value.trim();
    const videoUrl = document.getElementById('create-url').value.trim();
    showError(error, '');
    button.disabled = true;
    try {
      const room = await createRoom({ adminName: name, title, videoUrl });
      setName(name);
      setToken(room.code, room.adminToken);
      sessionStorage.setItem('bi:showKey', JSON.stringify({
        code: room.code,
        token: room.adminToken,
      }));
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
    const name = document.getElementById('join-name').value.trim();
    const code = document.getElementById('join-code').value.trim().toUpperCase();
    const token = document.getElementById('join-token').value.trim();
    showError(error, '');
    button.disabled = true;
    try {
      await getRoom(code);
      setName(name);
      if (token) {
        setToken(code, token);
        sessionStorage.setItem('bi:triedToken', code);
      }
      location.hash = `#/room/${code}`;
    } catch (err) {
      showError(error, err.message);
    } finally {
      button.disabled = false;
    }
  });
}
