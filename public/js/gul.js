let timers = [];

function later(fn, ms) {
  const id = window.setTimeout(fn, ms);
  timers.push(id);
}

function clearTimers() {
  for (const id of timers) window.clearTimeout(id);
  timers = [];
}

function fillDecor() {
  const petals = document.getElementById('gul-petals');
  const sparks = document.getElementById('gul-sparkles');
  petals.replaceChildren();
  sparks.replaceChildren();

  for (let i = 0; i < 26; i += 1) {
    const petal = document.createElement('span');
    petal.className = 'petal';
    petal.style.left = `${Math.random() * 100}%`;
    petal.style.animationDuration = `${8 + Math.random() * 7}s`;
    petal.style.animationDelay = `${Math.random() * 5}s`;
    petal.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 80)}px`);
    petals.appendChild(petal);
  }

  for (let i = 0; i < 32; i += 1) {
    const spark = document.createElement('span');
    spark.className = 'spark';
    spark.style.left = `${Math.random() * 100}%`;
    spark.style.top = `${Math.random() * 100}%`;
    spark.style.animationDelay = `${Math.random() * 2}s`;
    sparks.appendChild(spark);
  }
}

function fitStage() {
  const stage = document.getElementById('gul-stage');
  const inner = document.querySelector('.gul-inner');
  if (!stage || !inner) return;
  inner.style.transform = 'none';
  const available = stage.clientHeight - 24;
  const needed = inner.scrollHeight;
  const scale = needed > available ? Math.max(0.72, available / needed) : 1;
  inner.style.transform = scale < 1 ? `scale(${scale})` : 'none';
}

export function hideGulWelcome() {
  clearTimers();
  document.body.classList.remove('gul-open');
  const stage = document.getElementById('gul-stage');
  const inner = document.querySelector('.gul-inner');
  if (inner) inner.style.transform = '';
  if (stage) stage.hidden = true;
}

export function showGulWelcome() {
  return new Promise((resolve) => {
    const stage = document.getElementById('gul-stage');
    const envelope = document.getElementById('envelope');
    const letter = document.getElementById('gul-letter');
    const button = document.getElementById('gul-continue');
    if (!stage) {
      resolve();
      return;
    }

    clearTimers();
    fillDecor();
    envelope.classList.remove('is-open', 'is-spent');
    letter.classList.remove('is-open');
    button.classList.remove('is-ready');
    document.body.classList.add('gul-open');
    stage.hidden = false;
    fitStage();

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    later(() => envelope.classList.add('is-open'), reduced ? 0 : 2700);
    later(() => letter.classList.add('is-open'), reduced ? 0 : 3400);
    later(() => envelope.classList.add('is-spent'), reduced ? 0 : 4200);
    later(() => button.classList.add('is-ready'), reduced ? 0 : 4500);

    const finish = () => {
      button.removeEventListener('click', finish);
      hideGulWelcome();
      resolve();
    };
    button.addEventListener('click', finish);
  });
}
