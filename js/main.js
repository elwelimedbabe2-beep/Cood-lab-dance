// App wiring: landing page -> stage, loading, controls, theme and the frame loop.
// Three.js and the 3D modules are only downloaded once the visitor presses start.

import { TEAM, modelUrl } from './config.js';
import { AudioEngine } from './audio.js';
import { SongLibrary } from './library.js';
import { initI18n, onLanguageChange, t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const ui = {
  body: document.body, app: $('app'), header: $('topbar'), landing: $('landing'), stage: $('stage'), canvas: $('scene'),
  tagLayer: $('tags'), start: $('start'), theme: $('themeToggle'),
  loading: $('loading'), loadingText: $('loadingText'), loadingBar: $('loadingBar'), loadingPercent: $('loadingPercent'),
  error: $('error'), errorText: $('errorText'), retry: $('retry'),
  songDialog: $('songDialog'), songError: $('songError'), songList: $('songList'), closeSongs: $('closeSongs'),
  chooseSong: $('chooseSong'), file: $('songFile'),
  panel: $('panel'), play: $('play'), back10: $('back10'), fwd10: $('fwd10'), mute: $('mute'), volume: $('volume'), camera: $('camera'),
  viewName: $('viewName'), fullscreen: $('fullscreen'), home: $('home'), loadSong: $('loadSong'),
  progress: $('progress'), timeNow: $('timeNow'), timeTotal: $('timeTotal'),
  rotateHint: $('rotateHint'),
};

const store = {
  get(key) { try { return localStorage.getItem('codelab.' + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem('codelab.' + key, value); } catch { /* private mode */ } },
};

const audio = new AudioEngine();
const library = new SongLibrary();
const app = {
  stage: null, tags: null, dancers: [], modules: null, loadingPromise: null,
  active: false, raf: 0, last: 0, clock: 0, view: 'cinematic', session: 0, seeking: false, lastSecond: -1,
  song: '',                   // id of the song now loaded
};

/* ------------------------------------------------------------------ */
/* Theme                                                                */

function setTheme(name) {
  const theme = name === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  store.set('theme', theme);
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#eef0ff' : '#07050f';
  app.stage?.setTheme(theme);
  labelThemeButton();
}
function labelThemeButton() {
  const label = t(document.documentElement.dataset.theme === 'dark' ? 'themeLight' : 'themeDark');
  ui.theme.title = label;
  ui.theme.setAttribute('aria-label', label);
}

/* ------------------------------------------------------------------ */
/* Loading                                                              */

async function loadScene() {
  const [THREE, { GLTFLoader }, { MeshoptDecoder }, scene, dance, tags] = await Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
    import('./scene.js'),
    import('./dance.js'),
    import('./tags.js'),
  ]);
  app.modules = { THREE, dance };

  if (!app.stage) {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) throw new Error('webgl');
    app.stage = new scene.Stage(ui.canvas);
    app.stage.setTheme(document.documentElement.dataset.theme, true);
    app.views = scene.VIEWS;
    ui.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); showError('loadError'); });
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  setProgress(0);
  const models = new Array(TEAM.length);
  let next = 0;
  // A few at a time: kinder to phones and slow networks.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < TEAM.length) {
      const i = next++;
      models[i] = await loader.loadAsync(modelUrl(TEAM[i]));
      setProgress(++done / TEAM.length);
    }
  }));

  const anisotropy = Math.min(8, app.stage.renderer.capabilities.getMaxAnisotropy());
  app.dancers = TEAM.map((member, i) => {
    const model = models[i].scene;
    model.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.map) m.map.anisotropy = anisotropy; });
    const dancer = new dance.Dancer(member, model, i, TEAM.length);
    app.stage.scene.add(dancer.group);
    return dancer;
  });
  app.tags = new tags.NameTags(ui.tagLayer);
  app.tags.build(app.dancers);
  // Upload textures and compile shaders now, not on the first dance step.
  await app.stage.renderer.compileAsync(app.stage.scene, app.stage.camera);
}

function setProgress(fraction) {
  const percent = Math.round(fraction * 100);
  ui.loadingBar.style.transform = `scaleX(${fraction})`;
  ui.loadingPercent.textContent = `${percent}%`;
}

function showError(key) {
  ui.loading.hidden = true;
  ui.songDialog.hidden = true;
  ui.errorText.dataset.i18n = key;
  ui.errorText.textContent = t(key);
  ui.error.hidden = false;
}

/* ------------------------------------------------------------------ */
/* Entering and leaving the stage                                       */

async function enterStage() {
  const session = ++app.session;
  audio.unlock();                       // inside the click: allows sound later
  ui.body.dataset.screen = 'stage';
  ui.stage.hidden = false;
  ui.landing.hidden = true;
  ui.error.hidden = true;
  ui.panel.inert = true;
  ui.loadingText.dataset.i18n = 'loading';
  ui.loadingText.textContent = t('loading');
  ui.loading.hidden = app.dancers.length > 0;

  try {
    if (!app.dancers.length) {
      app.loadingPromise ||= loadScene().finally(() => { app.loadingPromise = null; });
      await app.loadingPromise;
    }
  } catch (err) {
    console.error(err);
    if (session === app.session) showError(err.message === 'webgl' ? 'webglError' : 'loadError');
    return;
  }
  if (session !== app.session) return;   // visitor went back home meanwhile

  app.active = true;
  relayout();
  startLoop();
  ui.panel.inert = false;

  if (!audio.buffer) {
    await loadInitialSong(session);
    if (session !== app.session) return;
  }
  ui.loading.hidden = true;
  showRotateHint();

  if (audio.buffer) startMusic();
  else openSongs();
  syncControls();
}

/* ------------------------------------------------------------------ */
/* Songs                                                                */

// A choice is remembered together with the default it replaced: when the site's
// default song changes, everyone hears the new one again.
const choiceKey = () => `song.${library.defaultId}`;

/** The visitor's last choice if it still exists, else the default song. */
async function loadInitialSong(session) {
  await library.load();
  const wanted = [store.get(choiceKey()), library.defaultId].find((id) => id && library.find(id));
  if (!wanted || session !== app.session) return;
  showAnalysing();
  try {
    await audio.loadSong(await library.data(wanted), library.find(wanted));
    app.song = wanted;
  } catch (err) {
    console.warn('Could not load the song', wanted, err);
    ui.songError.hidden = false;
  }
}

function showAnalysing() {
  ui.loadingText.dataset.i18n = 'analysing';
  ui.loadingText.textContent = t('analysing');
  ui.loadingPercent.textContent = '';
  ui.loading.hidden = false;
}

function renderSongs() {
  ui.songList.replaceChildren(...library.list().map((song) => {
    const row = document.createElement('li');
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'song';
    pick.dataset.song = song.id;
    pick.setAttribute('aria-current', String(app.song === song.id));

    const name = document.createElement('span');
    name.className = 'song__name';
    name.dir = 'auto';
    name.textContent = song.title;
    const sub = document.createElement('small');
    sub.textContent = [song.artist, song.isDefault ? t('songDefault') : ''].filter(Boolean).join(' · ');
    name.append(sub);

    pick.append(name);
    pick.addEventListener('click', () => chooseSong(song));
    row.append(pick);

    if (song.own) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'song__remove';
      remove.textContent = '🗑';
      remove.title = t('songRemove');
      remove.setAttribute('aria-label', `${t('songRemove')}: ${song.title}`);
      remove.addEventListener('click', async () => { await library.remove(song.id); renderSongs(); });
      row.append(remove);
    }
    return row;
  }));
}

function openSongs() {
  renderSongs();
  ui.songDialog.hidden = false;
  (ui.songList.querySelector('.song') || ui.chooseSong).focus({ preventScroll: true });
  ui.songList.scrollTop = 0;
}

function closeSongs() {
  ui.songDialog.hidden = true;
  ui.songError.hidden = true;
}

function chooseSong(song) {
  audio.unlock();
  playSong(() => library.data(song.id), song.id, song);
}

/** Loads a song, keeping the current one if the new file cannot be read. */
async function playSong(getData, id, hint, file) {
  const session = app.session, wasPlaying = audio.playing;
  audio.pause();
  closeSongs();
  showAnalysing();
  try {
    await new Promise((r) => setTimeout(r, 40));        // let the overlay paint
    await audio.loadSong(await getData(), hint);
    if (file) id = await library.save(file);
    if (session !== app.session) return;
    app.song = id;
    store.set(choiceKey(), id);
    ui.loading.hidden = true;
    startMusic();
  } catch (err) {
    console.warn('Could not decode audio file', err);
    if (session !== app.session) return;
    ui.loading.hidden = true;
    ui.songError.hidden = false;
    openSongs();
    if (wasPlaying) audio.play();
    syncControls();
  }
}

function goHome() {
  app.session++;
  app.active = false;
  cancelAnimationFrame(app.raf);
  app.raf = 0;
  audio.stop();
  exitFullscreen();
  ui.stage.hidden = true;
  ui.songDialog.hidden = true;
  ui.landing.hidden = false;
  ui.body.dataset.screen = 'landing';
  ui.start.focus();
}

function startMusic() {
  closeSongs();
  audio.unlock();
  audio.restart();
  syncControls();
}

/* ------------------------------------------------------------------ */
/* Layout                                                               */

function relayout() {
  const { stage, tags, dancers } = app;
  if (!stage || !dancers.length || ui.stage.hidden) return;
  const width = ui.stage.clientWidth, height = ui.stage.clientHeight;
  const immersive = ui.body.classList.contains('immersive');
  const header = immersive ? 8 : ui.header.offsetHeight;
  const panel = height - ui.panel.offsetTop + 4;
  const short = height < 520;
  const logo = short ? Math.max(24, height * 0.07) : height < 700 ? 40 : Math.min(130, height * 0.12);

  stage.size.w = width; stage.size.h = height;
  const positions = stage.layout(dancers.length);
  dancers.forEach((d, i) => d.group.position.copy(positions[i]));

  // How far apart will neighbours be on screen? Decides how the tags stack.
  const closeUp = app.view === 'women' || app.view === 'men';
  const span = (closeUp ? positions[4].x - positions[0].x : positions.at(-1).x - positions[0].x) + stage.spacing + 0.24;
  const pxPerMetre = Math.min((width - 16) / span, (height - header - logo - panel) / 2.6);
  const band = tags.measure(width, pxPerMetre * stage.spacing, width < 600 || short);

  // Dancers always keep a minimum of room, whatever the tags ask for.
  const top = Math.min(header + logo + band * 0.9, height - panel - 130);
  stage.resize(width, height, { top, bottom: panel, side: 8, logo, logoTop: header });
  app.headerHeight = header;
  stage.setView(app.view);
  tags.reset();
}

/* ------------------------------------------------------------------ */
/* Frame loop                                                           */

function startLoop() {
  if (app.raf) return;
  app.last = performance.now();
  app.raf = requestAnimationFrame(frame);
}

function frame(now) {
  if (!app.active) { app.raf = 0; return; }
  app.raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - app.last) / 1000));
  app.last = now;
  app.clock += dt;

  const features = audio.update(dt);
  // The dance is a pure function of the music position: pausing freezes it,
  // seeking moves it, and it can never drift away from the song.
  const started = audio.buffer && (audio.playing || audio.position > 0);
  const beat = started ? Math.max(0, audio.beat) : -1;

  for (let i = 0; i < app.dancers.length; i++) {
    app.dancers[i].update(beat, dt, app.clock, features.pulse, app.stage.widthFactor);
  }
  app.stage.update(dt, app.clock, features, beat, audio.playing);
  app.stage.render(dt);
  app.tags.update(app.stage.camera, app.stage.size.w, app.stage.size.h, dt, app.headerHeight + 4);
  updateProgress();
}

/* ------------------------------------------------------------------ */
/* Controls                                                             */

const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function updateProgress() {
  if (!audio.buffer || app.seeking) return;
  const time = audio.time, ratio = time / audio.duration;
  ui.progress.value = ratio * 1000;
  ui.progress.style.setProperty('--fill', `${ratio * 100}%`);
  const second = Math.floor(time);
  if (second !== app.lastSecond) { app.lastSecond = second; ui.timeNow.textContent = clockText(time); }
}

function setLabel(button, key) {
  const text = t(key);
  button.title = text;
  button.setAttribute('aria-label', text);
}

function syncControls() {
  ui.play.dataset.state = audio.playing ? 'playing' : 'paused';
  setLabel(ui.play, audio.playing ? 'pause' : 'play');
  ui.mute.dataset.state = audio.muted || audio.volume === 0 ? 'off' : 'on';
  ui.mute.setAttribute('aria-pressed', String(audio.muted));
  setLabel(ui.mute, audio.muted ? 'musicOn' : 'musicOff');
  ui.volume.style.setProperty('--fill', `${audio.volume * 100}%`);
  ui.timeTotal.textContent = clockText(audio.duration);
  setLabel(ui.loadSong, 'songs');
  const current = library.find(app.song);
  if (current) ui.loadSong.title = `${t('songs')} — ${current.title}`;
  ui.viewName.textContent = t('view_' + app.view);
  setLabel(ui.fullscreen, isFullscreen() ? 'exitFullscreen' : 'fullscreen');
  ui.fullscreen.dataset.state = isFullscreen() ? 'on' : 'off';
  app.lastSecond = -1;
  updateProgress();
}

function togglePlay() {
  if (!audio.buffer) { openSongs(); return; }
  if (audio.playing) audio.pause();
  else audio.play();
  syncControls();
}

function skip(seconds) {
  if (!audio.buffer) { openSongs(); return; }
  audio.skip(seconds);
  syncControls();
}

function nextView() {
  if (!app.views) return;
  app.view = app.views[(app.views.indexOf(app.view) + 1) % app.views.length];
  relayout();
  syncControls();
}

/* Fullscreen, with an "immersive" fallback where the API is missing (iPhone). */
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement) || ui.body.classList.contains('immersive');

async function toggleFullscreen() {
  if (isFullscreen()) { exitFullscreen(); return; }
  const el = ui.app;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  try {
    if (!request) throw new Error('unsupported');
    await request.call(el);
  } catch {
    ui.body.classList.add('immersive');
    relayout();
    syncControls();
  }
}

function exitFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.webkitFullscreenElement) document.webkitExitFullscreen();
  if (ui.body.classList.contains('immersive')) {
    ui.body.classList.remove('immersive');
    relayout();
    syncControls();
  }
}

let hintTimer = 0;
function showRotateHint() {
  const portraitPhone = matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
  ui.rotateHint.hidden = !portraitPhone;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => { ui.rotateHint.hidden = true; }, 5000);
}

function bind() {
  ui.start.addEventListener('click', enterStage);
  ui.retry.addEventListener('click', () => {
    if (!app.dancers.length) enterStage();
    else location.reload();
  });
  ui.theme.addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  ui.chooseSong.addEventListener('click', () => ui.file.click());
  ui.loadSong.addEventListener('click', () => (ui.songDialog.hidden ? openSongs() : closeSongs()));
  ui.closeSongs.addEventListener('click', closeSongs);
  ui.file.addEventListener('change', () => {
    const file = ui.file.files[0];
    ui.file.value = '';
    if (!file) return;
    audio.unlock();
    playSong(() => file.arrayBuffer(), '', {}, file);
  });

  ui.play.addEventListener('click', togglePlay);
  ui.back10.addEventListener('click', () => skip(-10));
  ui.fwd10.addEventListener('click', () => skip(10));
  ui.mute.addEventListener('click', () => {
    if (!audio.muted && audio.volume === 0) audio.setVolume(0.8);
    else audio.setMuted(!audio.muted);
    ui.volume.value = Math.round(audio.volume * 100);
    store.set('muted', audio.muted ? '1' : '0');
    syncControls();
  });
  ui.volume.addEventListener('input', () => {
    audio.setVolume(ui.volume.value / 100);
    audio.setMuted(false);
    store.set('volume', String(audio.volume));
    store.set('muted', '0');
    syncControls();
  });
  ui.progress.addEventListener('input', () => {
    if (!audio.buffer) return;
    app.seeking = true;
    const ratio = ui.progress.value / 1000;
    ui.progress.style.setProperty('--fill', `${ratio * 100}%`);
    ui.timeNow.textContent = clockText(ratio * audio.duration);
  });
  ui.progress.addEventListener('change', () => {
    if (audio.buffer) audio.seek((ui.progress.value / 1000) * audio.duration);
    app.seeking = false;
    syncControls();
  });
  ui.camera.addEventListener('click', nextView);
  ui.fullscreen.addEventListener('click', toggleFullscreen);
  ui.home.addEventListener('click', goHome);

  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(type, () => { relayout(); syncControls(); });
  }
  let pending = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(relayout);
  }).observe(ui.stage);

  document.addEventListener('keydown', (e) => {
    if (ui.stage.hidden || e.target.matches('input, button') || e.metaKey || e.ctrlKey) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') skip(-10);
    else if (e.key === 'ArrowRight') skip(10);
    else if (e.key === 'c') nextView();
    else if (e.key === 'f') toggleFullscreen();
    else if (e.key === 'Escape') { closeSongs(); exitFullscreen(); }
  });
  document.addEventListener('visibilitychange', () => { app.last = performance.now(); });

  onLanguageChange(() => {
    labelThemeButton();
    syncControls();
    if (!ui.songDialog.hidden) renderSongs();
    relayout();                          // header / panel sizes may change
  });
}

bind();
const savedVolume = parseFloat(store.get('volume'));
if (Number.isFinite(savedVolume)) audio.setVolume(savedVolume);
audio.setMuted(store.get('muted') === '1');
ui.volume.value = Math.round(audio.volume * 100);
initI18n();
setTheme(store.get('theme') || document.documentElement.dataset.theme);
syncControls();
ui.start.disabled = false;

// Handle for automated tests (?debug).
if (new URLSearchParams(location.search).has('debug')) window.codelab = { app, audio, library };
