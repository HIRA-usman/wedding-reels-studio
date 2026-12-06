const state = {
  people: [],
  reels: [],
  inspos: [],
  currentUserId: Number(localStorage.getItem('wedding_current_user_id')) || null,
  sessionToken: localStorage.getItem('wedding_session_token') || '',
  chatChannel: 'group', // 'group' | 'reel:<id>' | 'dm:<id>'
  activeView: 'reels',
  ceremonyFilter: '',
  isOnline: navigator.onLine,
  isSyncing: false,
  googleClientId: '',
};

const COLORS = ['#7c5dfa', '#d97706', '#ec4899', '#10b981', '#2563eb', '#db2777'];
const EVENTS = ['Dholki', 'Mehndi', 'Nikkah', 'Baraat', 'Walima'];
const localBlobUrls = new Map();

const WEDDING_STICKERS = [
  { id: 'dance', emoji: '💃', label: 'Dance Queen', bg: 'from-rose-500 to-pink-500' },
  { id: 'baraat', emoji: '🕺', label: 'Baraat Mode', bg: 'from-amber-500 to-orange-500' },
  { id: 'camera', emoji: '📸', label: 'Say Cheese!', bg: 'from-sky-500 to-indigo-500' },
  { id: 'haldi', emoji: '💛', label: 'Mehndi Glow', bg: 'from-yellow-400 to-amber-500' },
  { id: 'vibes', emoji: '✨', label: 'Shaadi Vibes', bg: 'from-fuchsia-500 to-purple-600' },
  { id: 'fire', emoji: '🔥', label: "That's Fire!", bg: 'from-orange-500 to-red-600' },
  { id: 'wrap', emoji: '🎬', label: "It's a Wrap", bg: 'from-emerald-500 to-teal-600' },
  { id: 'party', emoji: '🥳', label: 'Party Time', bg: 'from-pink-500 to-rose-600' },
];

const SESSION_TIMEOUT_MS = 2 * 60 * 60 * 1000;
let lastTouchWrite = 0;

function touchSession(force = false) {
  if (!state.currentUserId) return;
  const now = Date.now();
  if (force || now - lastTouchWrite > 30000) {
    lastTouchWrite = now;
    localStorage.setItem('wedding_session_last_active', String(now));
  }
}

function isSessionExpired() {
  if (!state.currentUserId) return false;
  const last = Number(localStorage.getItem('wedding_session_last_active') || 0);
  if (!last) return true;
  return Date.now() - last > SESSION_TIMEOUT_MS;
}

function setCurrentUser(id, token = null) {
  state.currentUserId = id ? Number(id) : null;
  if (state.currentUserId) {
    localStorage.setItem('wedding_current_user_id', String(state.currentUserId));
    if (token !== null) {
      state.sessionToken = token;
      localStorage.setItem('wedding_session_token', token);
    }
    touchSession(true);
    document.getElementById('sessionTimeoutBanner')?.classList.add('hidden');
  } else {
    state.sessionToken = '';
    localStorage.removeItem('wedding_current_user_id');
    localStorage.removeItem('wedding_session_token');
    localStorage.removeItem('wedding_session_last_active');
  }
}

function requireLogin(reason = 'login') {
  setCurrentUser(null);
  renderPeopleUI();
  const banner = document.getElementById('sessionTimeoutBanner');
  if (banner) {
    if (reason === 'timeout') {
      banner.textContent = '⏰ Your session timed out after a long break. Please sign in again to continue!';
      banner.classList.remove('hidden');
    } else if (reason === 'replaced') {
      banner.textContent = '⚠️ This email was just signed in on another device. Only one active login per email is allowed.';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }
  document.getElementById('authModal')?.classList.remove('hidden');
}

function launchConfetti() {
  const canvas = document.getElementById('confettiCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#7c5dfa', '#f59e0b', '#ec4899', '#10b981', '#fbbf24'];
  const pieces = Array.from({ length: 70 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 120,
    w: 6 + Math.random() * 6,
    h: 8 + Math.random() * 8,
    vx: (Math.random() - 0.5) * 4,
    vy: 3 + Math.random() * 4,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  let frame = 0;
  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    frame++;
    if (frame < 105) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(tick);
}

function getApiBase() {
  return (localStorage.getItem('wedding_server_url') || '').replace(/\/+$/, '');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isNetworkError(err) {
  return !navigator.onLine || err instanceof TypeError || /failed to fetch|network/i.test(err?.message || '');
}

function eventPastelStyle(ceremony) {
  switch (ceremony) {
    case 'Dholki':
      return { bg: 'bg-[#e9e2fb]', badge: 'bg-[#ede9fe] text-[#5b3fd9]', blob: 'bg-[#dcd0f9]' };
    case 'Mehndi':
      return { bg: 'bg-[#f4ebc3]', badge: 'bg-[#fef3c7] text-amber-800', blob: 'bg-[#ebe0ad]' };
    case 'Nikkah':
      return { bg: 'bg-[#f8e1ea]', badge: 'bg-pink-100 text-pink-800', blob: 'bg-[#f2cedc]' };
    case 'Baraat':
      return { bg: 'bg-[#f4dfd7]', badge: 'bg-orange-100 text-orange-800', blob: 'bg-[#ebd0c5]' };
    case 'Walima':
      return { bg: 'bg-[#d8ece4]', badge: 'bg-emerald-100 text-emerald-800', blob: 'bg-[#c5e2d7]' };
    default:
      return { bg: 'bg-[#ebe7f7]', badge: 'bg-slate-100 text-slate-700', blob: 'bg-[#ddd6f3]' };
  }
}

async function updateSyncBadge() {
  const btn = document.getElementById('syncStatusBtn');
  if (!btn) return;
  const queue = await OfflineStore.queueGetAll().catch(() => []);
  const count = queue.length;
  if (state.isSyncing) {
    btn.className = 'hidden sm:inline-flex px-3 py-1.5 text-xs font-semibold rounded-full border border-purple-200 bg-purple-50 text-[#5b3fd9]';
    btn.textContent = `🔄 Syncing ${count}...`;
  } else if (!state.isOnline) {
    btn.className = 'hidden sm:inline-flex px-3 py-1.5 text-xs font-semibold rounded-full border border-amber-300 bg-amber-50 text-amber-800';
    btn.textContent = count > 0 ? `🟠 Offline · ${count} pending` : '🟠 Offline';
  } else if (count > 0) {
    btn.className = 'hidden sm:inline-flex px-3 py-1.5 text-xs font-semibold rounded-full border border-amber-300 bg-amber-50 text-amber-800 cursor-pointer';
    btn.textContent = `🟡 ${count} pending · Sync`;
  } else {
    btn.className = 'hidden sm:inline-flex px-3 py-1.5 text-xs font-semibold rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700';
    btn.textContent = '🟢 Online';
  }
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.currentUserId && state.sessionToken) {
    headers['X-User-Id'] = String(state.currentUserId);
    headers['X-Session-Token'] = state.sessionToken;
  }
  const res = await fetch(getApiBase() + url, { ...options, headers });
  state.isOnline = true;
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    if (res.status === 401 && err.code === 'SESSION_REPLACED') {
      requireLogin('replaced');
    }
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

async function verifyActiveSession() {
  if (!state.currentUserId || !state.sessionToken || !navigator.onLine) return;
  try {
    const res = await fetch(
      `${getApiBase()}/api/auth/session?user_id=${state.currentUserId}&token=${encodeURIComponent(state.sessionToken)}`
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data.valid === false) {
      requireLogin('replaced');
    }
  } catch {
    // Offline
  }
}

// --- Navigation ---
window.navigateTo = (view) => {
  state.activeView = view;
  const views = ['overview', 'reels', 'add-reel', 'inspos', 'schedule', 'messages', 'settings'];
  for (const v of views) {
    document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== view);
  }
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const active = btn.dataset.nav === view;
    btn.className = active
      ? 'nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold bg-[#ede9fe] text-[#5b3fd9] transition'
      : 'nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50 transition';
  });
  document.getElementById('floatingChatBtn')?.classList.toggle('hidden', view === 'messages');
  document.getElementById('mobileDrawer')?.classList.add('hidden');
  if (view === 'messages') loadMessages().catch(() => {});
  if (view === 'overview') renderOverview();
  if (view === 'schedule') renderSchedule();
};

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => navigateTo(btn.dataset.nav));
});

document.querySelectorAll('.event-jump').forEach((btn) => {
  btn.addEventListener('click', () => {
    setCeremonyFilter(btn.dataset.event);
    navigateTo('reels');
  });
});

document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
  document.getElementById('mobileDrawer')?.classList.remove('hidden');
});
document.getElementById('closeMobileDrawerBtn')?.addEventListener('click', () => {
  document.getElementById('mobileDrawer')?.classList.add('hidden');
});
document.getElementById('mobileDrawer')?.addEventListener('click', (e) => {
  if (e.target.id === 'mobileDrawer') e.currentTarget.classList.add('hidden');
});
document.getElementById('openAddReelBtn')?.addEventListener('click', () => navigateTo('add-reel'));

// --- Data Loaders ---
async function loadPeople() {
  try {
    const serverPeople = await api('/api/people');
    const queue = await OfflineStore.queueGetAll();
    const pendingPeople = queue.filter((q) => q.type === 'CREATE_PERSON').map((q) => q.localPerson);
    state.people = [...serverPeople, ...pendingPeople];
    await OfflineStore.cacheSet('people', state.people);
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      state.people = await OfflineStore.cacheGet('people', []);
    } else throw err;
  }
  if (state.currentUserId && !state.people.some((p) => p.id === state.currentUserId)) {
    setCurrentUser(null);
  }
  renderPeopleUI();
  updateSyncBadge();
}

async function loadReels() {
  try {
    const serverReels = await api('/api/reels');
    const queue = await OfflineStore.queueGetAll();
    const pendingReels = queue
      .filter((q) => q.type === 'CREATE_REEL')
      .map((q) => ({ ...q.localReel, _pending: true, _videoBlob: q.videoBlob || null, _coverBlob: q.coverBlob || null }))
      .reverse();
    const deletedIds = new Set(queue.filter((q) => q.type === 'DELETE_REEL').map((q) => q.reelId));
    const statusMap = new Map();
    queue.filter((q) => q.type === 'UPDATE_STATUS').forEach((q) => statusMap.set(q.reelId, q.status));
    const merged = serverReels
      .filter((r) => !deletedIds.has(r.id))
      .map((r) => (statusMap.has(r.id) ? { ...r, status: statusMap.get(r.id), _pending: true } : r));
    state.reels = [...pendingReels, ...merged];
    await OfflineStore.cacheSet('reels', state.reels);
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      state.reels = await OfflineStore.cacheGet('reels', []);
    } else throw err;
  }
  renderOverview();
  renderReels();
  renderSchedule();
  renderChatChannelSelect();
  updateSyncBadge();
}

async function loadInspos() {
  try {
    const serverInspos = await api('/api/inspos');
    const queue = await OfflineStore.queueGetAll();
    const pendingInspos = queue
      .filter((q) => q.type === 'CREATE_INSPO')
      .map((q) => ({ ...q.localInspo, _pending: true, _imageBlob: q.imageBlob || null }))
      .reverse();
    const deletedIds = new Set(queue.filter((q) => q.type === 'DELETE_INSPO').map((q) => q.inspoId));
    state.inspos = [...pendingInspos, ...serverInspos.filter((i) => !deletedIds.has(i.id))];
    await OfflineStore.cacheSet('inspos', state.inspos);
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      state.inspos = await OfflineStore.cacheGet('inspos', []);
    } else throw err;
  }
  renderInspos();
}

async function loadMessages() {
  if (!state.currentUserId) return;
  const cacheKey = `messages:${state.chatChannel}:${state.currentUserId}`;
  let messages = [];
  try {
    let url = '/api/messages?channel=group';
    if (state.chatChannel.startsWith('reel:')) {
      url = `/api/messages?channel=reel&reel_id=${state.chatChannel.split(':')[1]}`;
    } else if (state.chatChannel.startsWith('dm:')) {
      url = `/api/messages?channel=dm&user_id=${state.currentUserId}&peer_id=${state.chatChannel.split(':')[1]}`;
    }
    const serverMsgs = await api(url);
    const queue = await OfflineStore.queueGetAll();
    const pendingMsgs = queue
      .filter((q) => q.type === 'CREATE_MESSAGE' && q.channelKey === state.chatChannel)
      .map((q) => ({ ...q.localMessage, _pending: true }));
    messages = [...serverMsgs, ...pendingMsgs];
    await OfflineStore.cacheSet(cacheKey, messages);
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      messages = await OfflineStore.cacheGet(cacheKey, []);
    } else return;
  }
  updateChatHeader();
  renderMessages(messages);
  updateSyncBadge();
}

// --- Renderers ---
function renderPeopleUI() {
  const activeUser = state.people.find((p) => p.id === state.currentUserId);
  const avatarEl = document.getElementById('currentUserAvatar');
  const labelEl = document.getElementById('currentUserLabel');
  const logoutBtn = document.getElementById('logoutBtn');
  const settingsAvatar = document.getElementById('settingsAvatar');
  const settingsName = document.getElementById('settingsName');
  const settingsRole = document.getElementById('settingsRole');

  if (avatarEl && labelEl) {
    if (activeUser) {
      labelEl.textContent = activeUser.name;
      if (activeUser.avatar_url) {
        avatarEl.innerHTML = `<img src="${escapeHtml(activeUser.avatar_url)}" class="w-full h-full object-cover" alt="" />`;
        if (settingsAvatar) settingsAvatar.innerHTML = `<img src="${escapeHtml(activeUser.avatar_url)}" class="w-full h-full object-cover" alt="" />`;
      } else {
        avatarEl.style.background = '#e6d5c3';
        avatarEl.textContent = activeUser.name.charAt(0).toUpperCase();
        if (settingsAvatar) settingsAvatar.textContent = activeUser.name.charAt(0).toUpperCase();
      }
      if (settingsName) settingsName.textContent = activeUser.name;
      if (settingsRole) settingsRole.textContent = `${activeUser.role} · Wedding crew member`;
      logoutBtn?.classList.remove('hidden');
    } else {
      avatarEl.style.background = '#e6d5c3';
      avatarEl.textContent = '👤';
      labelEl.textContent = 'Sign in';
      if (settingsName) settingsName.textContent = 'Not signed in';
      logoutBtn?.classList.add('hidden');
    }
  }

  const optionsHtml = state.people
    .map((p) => `<option value="${p.id}" ${p.id === state.currentUserId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.role)})</option>`)
    .join('');
  document.getElementById('currentUserSelect').innerHTML = optionsHtml;
  const modalSwitch = document.getElementById('modalUserSwitch');
  if (modalSwitch) modalSwitch.innerHTML = optionsHtml;

  const filterPerson = document.getElementById('filterPerson');
  const prevFilter = filterPerson.value;
  filterPerson.innerHTML = '<option value="">All Participants</option>' + state.people.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
  filterPerson.value = prevFilter;

  const checkboxes = document.getElementById('reelAssigneesCheckboxes');
  checkboxes.innerHTML = state.people
    .map(
      (p) => `
      <label class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-200 text-xs cursor-pointer hover:bg-[#ede9fe]">
        <input type="checkbox" name="assignee_ids" value="${p.id}" class="accent-[#7c5dfa]" />
        <span>${escapeHtml(p.name)}</span>
      </label>
    `
    )
    .join('');

  renderChatChannelSelect();
}

function renderOverview() {
  const statsEl = document.getElementById('overviewStats');
  const upNextEl = document.getElementById('overviewUpNext');
  if (!statsEl || !upNextEl) return;

  const total = state.reels.length;
  const ideas = state.reels.filter((r) => r.status === 'Idea').length;
  const assigned = state.reels.filter((r) => ['Assigned', 'Filming'].includes(r.status)).length;
  const done = state.reels.filter((r) => r.status === 'Posted').length;
  const pad = (n) => String(n).padStart(2, '0');

  statsEl.innerHTML = `
    <div class="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm">
      <div class="text-2xl font-extrabold text-[#7c5dfa]">${pad(total)}</div>
      <div class="text-xs text-slate-500 mt-0.5">Total reels</div>
    </div>
    <div class="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm">
      <div class="text-2xl font-extrabold text-amber-600">${pad(ideas)}</div>
      <div class="text-xs text-slate-500 mt-0.5">Ideas</div>
    </div>
    <div class="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm">
      <div class="text-2xl font-extrabold text-rose-500">${pad(assigned)}</div>
      <div class="text-xs text-slate-500 mt-0.5">Assigned</div>
    </div>
    <div class="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm">
      <div class="text-2xl font-extrabold text-emerald-600">${pad(done)}</div>
      <div class="text-xs text-slate-500 mt-0.5">Posted</div>
    </div>
  `;

  const upcoming = state.reels.slice(0, 4);
  upNextEl.innerHTML = upcoming.length
    ? upcoming
        .map((r) => {
          const st = eventPastelStyle(r.ceremony);
          return `
            <div onclick="discussReel(${r.id})" class="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 cursor-pointer border border-slate-100 transition">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-xl ${st.bg} flex items-center justify-center text-sm shrink-0">🎬</div>
                <div class="min-w-0">
                  <div class="text-sm font-bold text-slate-900 truncate">${escapeHtml(r.title)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(r.ceremony)} · ${escapeHtml(r.cast_size)}</div>
                </div>
              </div>
              <span class="text-xs font-semibold text-slate-500 shrink-0">${escapeHtml(r.status)} ›</span>
            </div>
          `;
        })
        .join('')
    : '<div class="text-xs text-slate-400 py-4 text-center">No reels yet — add your first reel idea!</div>';
}

function setCeremonyFilter(val) {
  state.ceremonyFilter = val;
  document.querySelectorAll('.ceremony-pill').forEach((btn) => {
    const active = btn.dataset.ceremonyPill === val;
    btn.className = active
      ? 'ceremony-pill px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#ede9fe] text-[#5b3fd9]'
      : 'ceremony-pill px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50';
  });
  renderReels();
}

document.querySelectorAll('.ceremony-pill').forEach((btn) => {
  btn.addEventListener('click', () => setCeremonyFilter(btn.dataset.ceremonyPill));
});

function getFilteredReels() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const ceremony = state.ceremonyFilter;
  const cast = document.getElementById('filterCast').value;
  const personId = Number(document.getElementById('filterPerson').value);
  const status = document.getElementById('filterStatus').value;

  return state.reels.filter((r) => {
    if (ceremony && r.ceremony !== ceremony) return false;
    if (cast && r.cast_size !== cast) return false;
    if (status && r.status !== status) return false;
    if (personId && !r.assignees.some((a) => a.id === personId)) return false;
    if (q) {
      const hay = `${r.title} ${r.notes} ${r.ceremony}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderReels() {
  const list = document.getElementById('reelsList');
  const reels = getFilteredReels();

  const cardsHtml = reels
    .map((r, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const st = eventPastelStyle(r.ceremony);

      let videoSrc = '';
      if (r._videoBlob) {
        if (!localBlobUrls.has(r.id)) localBlobUrls.set(r.id, URL.createObjectURL(r._videoBlob));
        videoSrc = localBlobUrls.get(r.id);
      } else if (r.video_filename) {
        videoSrc = `${getApiBase()}/uploads/${encodeURIComponent(r.video_filename)}`;
      }

      let coverSrc = '';
      if (r._coverBlob) {
        const key = `cover:${r.id}`;
        if (!localBlobUrls.has(key)) localBlobUrls.set(key, URL.createObjectURL(r._coverBlob));
        coverSrc = localBlobUrls.get(key);
      } else if (r.cover_filename) {
        coverSrc = `${getApiBase()}/uploads/${encodeURIComponent(r.cover_filename)}`;
      } else if (r.thumbnail_url) {
        coverSrc = r.thumbnail_url;
      }

      let mediaHtml = '';
      if (videoSrc) {
        const srcWithFrame = videoSrc.startsWith('blob:') ? videoSrc : `${videoSrc}#t=0.1`;
        mediaHtml = `<video controls playsinline preload="metadata" ${coverSrc ? `poster="${escapeHtml(coverSrc)}"` : ''} class="w-full h-48 object-cover rounded-xl bg-black" src="${srcWithFrame}"></video>`;
      } else if (coverSrc) {
        mediaHtml = `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(r.title)}" onclick="openLightbox('${escapeHtml(coverSrc)}', '${escapeHtml(r.title)}')" class="w-full h-48 object-cover rounded-xl cursor-pointer hover:opacity-95 transition" />`;
      } else {
        mediaHtml = `
          <div class="h-44 rounded-xl ${st.bg} relative overflow-hidden flex items-center justify-center">
            <span class="absolute top-3 left-3 text-xs font-bold text-slate-600/80">${num}</span>
            <div class="absolute -top-6 -right-6 w-24 h-24 rounded-full ${st.blob}"></div>
            <div class="w-16 h-24 rounded-2xl bg-white shadow-sm -rotate-6 flex items-center justify-center relative z-10">
              <div class="w-8 h-8 rounded-full bg-[#ede9fe] text-[#7c5dfa] flex items-center justify-center text-xs">▶</div>
            </div>
            <span class="absolute bottom-3 right-4 text-white text-lg">✦</span>
          </div>
        `;
      }

      const assigneesHtml =
        r.assignees.length > 0
          ? r.assignees
              .map(
                (a) =>
                  `<span class="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full text-[11px] font-medium text-white" style="background:${escapeHtml(a.avatar_color)}">${
                    a.avatar_url ? `<img src="${escapeHtml(a.avatar_url)}" class="w-3.5 h-3.5 rounded-full object-cover" alt="" />` : ''
                  }${escapeHtml(a.name)}</span>`
              )
              .join('')
          : '<span class="text-xs text-slate-400">Not assigned</span>';

      return `
        <article class="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-3">
          <div>
            ${mediaHtml}
            <div class="mt-3 flex items-center justify-between gap-2">
              <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                ${escapeHtml(r.ceremony)} · ${escapeHtml(r.cast_size.replace(/.*\((.*)\)/, '$1'))}
              </span>
            </div>
            <h3 class="font-bold text-slate-900 text-base mt-1">${escapeHtml(r.title)}</h3>
            ${r.notes ? `<p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHtml(r.notes)}</p>` : ''}
            <div class="flex flex-wrap gap-1 mt-2">${assigneesHtml}</div>
          </div>

          <div class="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <select onchange="updateReelStatus(${r.id}, this.value)" class="text-xs font-semibold px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-slate-700">
              ${['Idea', 'Assigned', 'Filming', 'Posted'].map((s) => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            <div class="flex items-center gap-2.5">
              ${r.instagram_url ? `<a href="${escapeHtml(r.instagram_url)}" target="_blank" rel="noopener noreferrer" class="text-xs text-slate-400 hover:text-[#7c5dfa]" title="Instagram Link">🔗</a>` : ''}
              <button onclick="discussReel(${r.id})" class="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#ede9fe] text-[#5b3fd9] hover:bg-[#e0d9fd] transition">
                💬 ${r.message_count || 0}
              </button>
              <button onclick="deleteReel(${r.id})" class="text-xs text-slate-400 hover:text-rose-600">✕</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  const addCardHtml = `
    <button type="button" onclick="navigateTo('add-reel')"
      class="min-h-[260px] rounded-2xl border-2 border-dashed border-[#d8cff8] bg-[#faf8ff] hover:bg-[#f3effe] flex flex-col items-center justify-center gap-2 p-6 text-center transition">
      <span class="w-9 h-9 rounded-full bg-[#ede9fe] text-[#7c5dfa] flex items-center justify-center text-lg font-bold">+</span>
      <span class="text-sm font-bold text-slate-800">Something new?</span>
      <span class="text-xs text-slate-400">Add your next reel idea.</span>
    </button>
  `;

  list.innerHTML = cardsHtml + addCardHtml;
}

function renderSchedule() {
  const el = document.getElementById('scheduleAgenda');
  if (!el) return;
  el.innerHTML = EVENTS.map((ev, idx) => {
    const st = eventPastelStyle(ev);
    const evReels = state.reels.filter((r) => r.ceremony === ev);
    const summary = evReels.length
      ? evReels.map((r) => r.title).join(' · ')
      : 'No reels scheduled yet';
    return `
      <div onclick="setCeremonyFilter('${ev}'); navigateTo('reels');" class="py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 px-2 rounded-xl transition">
        <div class="flex items-center gap-3.5 min-w-0">
          <div class="w-12 h-12 rounded-2xl ${st.bg} flex flex-col items-center justify-center shrink-0">
            <span class="text-[9px] font-bold text-slate-500 uppercase">Event</span>
            <span class="text-sm font-extrabold text-slate-800 leading-none">0${idx + 1}</span>
          </div>
          <div class="min-w-0">
            <div class="font-bold text-sm text-slate-900">${ev}</div>
            <div class="text-xs text-slate-500 truncate">${escapeHtml(summary)}</div>
          </div>
        </div>
        <span class="text-slate-400 text-sm shrink-0">${evReels.length} ›</span>
      </div>
    `;
  }).join('');
}

function renderInspos() {
  const grid = document.getElementById('insposGrid');
  if (!grid) return;
  const q = (document.getElementById('inspoSearchInput')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('filterInspoCategory')?.value || '';
  const cer = document.getElementById('filterInspoCeremony')?.value || '';

  const filtered = state.inspos.filter((item) => {
    if (cat && item.category !== cat) return false;
    if (cer && item.ceremony !== cer) return false;
    if (q && !`${item.title} ${item.notes} ${item.category} ${item.ceremony}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center">
        <div class="text-3xl mb-2">🔖✨</div>
        <div class="font-semibold text-sm text-slate-800">No saved ideas yet</div>
        <p class="text-xs text-slate-400 mt-1">Add outfit, pose, decor, or mehndi inspo images!</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered
    .map((item) => {
      const st = eventPastelStyle(item.ceremony);
      let imgSrc = '';
      if (item._imageBlob) {
        const key = `inspo:${item.id}`;
        if (!localBlobUrls.has(key)) localBlobUrls.set(key, URL.createObjectURL(item._imageBlob));
        imgSrc = localBlobUrls.get(key);
      } else if (item.image_filename) {
        imgSrc = `${getApiBase()}/uploads/${encodeURIComponent(item.image_filename)}`;
      } else if (item.image_url) {
        imgSrc = item.image_url;
      }

      const media = imgSrc
        ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title)}" onclick="openLightbox('${escapeHtml(imgSrc)}', '${escapeHtml(item.title)}')" class="w-full h-44 object-cover cursor-pointer hover:opacity-95 transition" />`
        : `<div class="w-full h-36 ${st.bg} flex items-center justify-center text-2xl text-[#7c5dfa]">▶</div>`;

      return `
        <article class="bg-white rounded-2xl border border-slate-200/70 shadow-sm overflow-hidden flex flex-col justify-between">
          <div>
            ${media}
            <div class="p-3">
              <div class="flex flex-wrap gap-1 mb-1">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#ede9fe] text-[#5b3fd9]">${escapeHtml(item.category)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${st.badge}">${escapeHtml(item.ceremony)}</span>
              </div>
              <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(item.title)}</h4>
              ${item.notes ? `<p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${escapeHtml(item.notes)}</p>` : ''}
            </div>
          </div>
          <div class="px-3 pb-2.5 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <button onclick="shareInspoInChat(${item.id})" class="text-[#7c5dfa] font-semibold hover:underline">💬 Share</button>
            <button onclick="deleteInspo(${item.id})" class="text-slate-400 hover:text-rose-600">Delete</button>
          </div>
        </article>
      `;
    })
    .join('');
}

// --- Chat ---
function renderChatChannelSelect() {
  const chatSelect = document.getElementById('chatChannelSelect');
  if (!chatSelect) return;
  const prevChat = state.chatChannel;
  const reelOptions = state.reels
    .map((r) => `<option value="reel:${r.id}">🎬 ${escapeHtml(r.title)} (${r.message_count || 0})</option>`)
    .join('');
  const dmOptions = state.people
    .filter((p) => p.id !== state.currentUserId)
    .map((p) => `<option value="dm:${p.id}">💬 DM: ${escapeHtml(p.name)}</option>`)
    .join('');

  chatSelect.innerHTML = `
    <option value="group">📢 Main Wedding Chat</option>
    ${reelOptions ? `<optgroup label="🎬 Reel Chats">${reelOptions}</optgroup>` : ''}
    ${dmOptions ? `<optgroup label="💬 Direct Messages">${dmOptions}</optgroup>` : ''}
  `;
  if ([...chatSelect.options].some((o) => o.value === prevChat)) chatSelect.value = prevChat;
  else {
    state.chatChannel = 'group';
    chatSelect.value = 'group';
  }
  updateChatHeader();
}

function updateChatHeader() {
  const titleEl = document.getElementById('chatHeaderTitle');
  const subEl = document.getElementById('chatHeaderSub');
  const backBtn = document.getElementById('backToMainChatBtn');
  if (!titleEl || !subEl) return;

  if (state.chatChannel.startsWith('reel:')) {
    const reel = state.reels.find((r) => r.id === Number(state.chatChannel.split(':')[1]));
    titleEl.textContent = reel ? `🎬 ${reel.title}` : 'Reel Chat';
    subEl.textContent = reel ? `${reel.ceremony} · ${reel.cast_size}` : 'Reel discussion';
    backBtn?.classList.remove('hidden');
  } else if (state.chatChannel.startsWith('dm:')) {
    const peer = state.people.find((p) => p.id === Number(state.chatChannel.split(':')[1]));
    titleEl.textContent = `💬 ${peer ? peer.name : 'Direct Message'}`;
    subEl.textContent = 'Private 1-on-1 chat';
    backBtn?.classList.remove('hidden');
  } else {
    titleEl.textContent = 'The wedding crew';
    subEl.textContent = `${state.people.length} members · stickers, emojis & text`;
    backBtn?.classList.add('hidden');
  }
}

function renderMessages(messages) {
  const box = document.getElementById('chatMessages');
  if (!box) return;
  if (messages.length === 0) {
    box.innerHTML = '<div class="text-center text-xs text-slate-400 py-10">No messages yet. Send a sticker or say hi! ✨</div>';
    return;
  }

  box.innerHTML = messages
    .map((m) => {
      const isMe = m.sender_id === state.currentUserId;
      const time = m.created_at ? m.created_at.slice(11, 16) : '';
      const avatarHtml = m.sender_avatar_url
        ? `<img src="${escapeHtml(m.sender_avatar_url)}" class="w-4 h-4 rounded-full object-cover" alt="" />`
        : '';

      let bubbleHtml;
      if (m.msg_type === 'sticker') {
        const sticker = WEDDING_STICKERS.find((s) => s.id === m.body) || { emoji: '✨', label: m.body, bg: 'from-purple-500 to-pink-500' };
        bubbleHtml = `
          <div class="rounded-2xl px-4 py-3 bg-gradient-to-br ${sticker.bg} text-white shadow-sm flex flex-col items-center min-w-[110px]">
            <div class="text-3xl leading-none mb-1">${sticker.emoji}</div>
            <div class="text-[10px] font-bold uppercase tracking-wide">${escapeHtml(sticker.label)}</div>
          </div>
        `;
      } else {
        bubbleHtml = `
          <div class="max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${
            isMe ? 'bg-[#ede9fe] text-slate-900 rounded-br-sm' : 'bg-white border border-slate-200/80 text-slate-800 rounded-bl-sm'
          }">
            <div>${escapeHtml(m.body)}</div>
            ${m._pending ? '<div class="text-[10px] text-slate-400 mt-0.5">⏳ Waiting for net...</div>' : ''}
          </div>
        `;
      }

      return `
        <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
          <div class="flex items-center gap-1 text-[11px] text-slate-400 mb-0.5 px-1">
            ${avatarHtml}<span>${escapeHtml(isMe ? 'You' : m.sender_name || 'Someone')}</span> · ${escapeHtml(time)}
          </div>
          ${bubbleHtml}
        </div>
      `;
    })
    .join('');
  box.scrollTop = box.scrollHeight;
}

function renderStickerGrid() {
  const grid = document.getElementById('stickerGrid');
  if (!grid) return;
  grid.innerHTML = WEDDING_STICKERS.map(
    (s) => `
      <button type="button" data-sticker-id="${s.id}"
        class="sticker-btn flex flex-col items-center justify-center p-2 rounded-xl bg-white border border-slate-200/70 hover:border-[#7c5dfa] shadow-sm transition">
        <span class="text-2xl leading-none">${s.emoji}</span>
        <span class="text-[10px] font-semibold text-slate-600 mt-1 truncate w-full text-center">${escapeHtml(s.label)}</span>
      </button>
    `
  ).join('');
  grid.querySelectorAll('.sticker-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('stickerTray')?.classList.add('hidden');
      sendChatMessage({ body: btn.dataset.stickerId, msg_type: 'sticker' });
    });
  });
}
renderStickerGrid();

// --- Actions ---
window.updateReelStatus = async (id, status) => {
  if (status === 'Posted') launchConfetti();
  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api(`/api/reels/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    await loadReels();
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      await OfflineStore.queueAdd({ type: 'UPDATE_STATUS', reelId: id, status });
      state.reels = state.reels.map((r) => (r.id === id ? { ...r, status, _pending: true } : r));
      await OfflineStore.cacheSet('reels', state.reels);
      renderReels();
      updateSyncBadge();
    } else alert(err.message || 'Failed to update');
  }
};

window.deleteReel = async (id) => {
  if (!confirm('Delete this reel?')) return;
  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api(`/api/reels/${id}`, { method: 'DELETE' });
    await loadReels();
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      if (id > 0) await OfflineStore.queueAdd({ type: 'DELETE_REEL', reelId: id });
      state.reels = state.reels.filter((r) => r.id !== id);
      await OfflineStore.cacheSet('reels', state.reels);
      renderReels();
      updateSyncBadge();
    } else alert(err.message || 'Failed to delete');
  }
};

window.discussReel = (reelId) => {
  state.chatChannel = `reel:${reelId}`;
  const chatSelect = document.getElementById('chatChannelSelect');
  if (chatSelect) chatSelect.value = state.chatChannel;
  navigateTo('messages');
  document.getElementById('chatInput')?.focus();
};

window.openLightbox = (src, title) => {
  document.getElementById('lightboxImg').src = src;
  document.getElementById('lightboxTitle').textContent = title || 'Wedding Inspo';
  document.getElementById('lightboxModal').classList.remove('hidden');
};
document.getElementById('closeLightboxBtn')?.addEventListener('click', () => document.getElementById('lightboxModal').classList.add('hidden'));
document.getElementById('lightboxModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'lightboxModal') e.currentTarget.classList.add('hidden');
});

window.shareInspoInChat = async (id) => {
  const item = state.inspos.find((i) => i.id === id);
  if (!item) return;
  state.chatChannel = 'group';
  const chatSelect = document.getElementById('chatChannelSelect');
  if (chatSelect) chatSelect.value = 'group';
  navigateTo('messages');
  await sendChatMessage({
    body: `✨ Inspo (${item.category} · ${item.ceremony}): ${item.title}${item.notes ? ` — ${item.notes}` : ''}`,
    msg_type: 'text',
  });
};

window.deleteInspo = async (id) => {
  if (!confirm('Delete this inspo?')) return;
  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api(`/api/inspos/${id}`, { method: 'DELETE' });
    await loadInspos();
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      if (id > 0) await OfflineStore.queueAdd({ type: 'DELETE_INSPO', inspoId: id });
      state.inspos = state.inspos.filter((i) => i.id !== id);
      await OfflineStore.cacheSet('inspos', state.inspos);
      renderInspos();
      updateSyncBadge();
    } else alert(err.message || 'Failed to delete');
  }
};

async function sendChatMessage({ body, msg_type = 'text' }) {
  if (!body) return;
  if (!state.currentUserId) {
    requireLogin('login');
    return;
  }
  const recipient_id = state.chatChannel.startsWith('dm:') ? Number(state.chatChannel.split(':')[1]) : null;
  const reel_id = state.chatChannel.startsWith('reel:') ? Number(state.chatChannel.split(':')[1]) : null;
  const payload = { sender_id: state.currentUserId, recipient_id, reel_id, msg_type, body };

  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (reel_id) {
      state.reels = state.reels.map((r) => (r.id === reel_id ? { ...r, message_count: (r.message_count || 0) + 1 } : r));
      renderReels();
      renderChatChannelSelect();
    }
    await loadMessages();
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      const sender = state.people.find((p) => p.id === state.currentUserId);
      const localMessage = {
        id: -Date.now(),
        ...payload,
        sender_name: sender?.name || 'You',
        sender_avatar_url: sender?.avatar_url || '',
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
        _pending: true,
      };
      await OfflineStore.queueAdd({ type: 'CREATE_MESSAGE', channelKey: state.chatChannel, payload, localMessage });
      const cacheKey = `messages:${state.chatChannel}:${state.currentUserId}`;
      const cached = await OfflineStore.cacheGet(cacheKey, []);
      cached.push(localMessage);
      await OfflineStore.cacheSet(cacheKey, cached);
      renderMessages(cached);
      updateSyncBadge();
    } else alert(err.message || 'Failed to send');
  }
}

// --- Event Listeners ---
['searchInput', 'filterCast', 'filterPerson', 'filterStatus'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', renderReels);
  document.getElementById(id)?.addEventListener('change', renderReels);
});
['inspoSearchInput', 'filterInspoCategory', 'filterInspoCeremony'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', renderInspos);
  document.getElementById(id)?.addEventListener('change', renderInspos);
});

document.getElementById('chatChannelSelect')?.addEventListener('change', (e) => {
  state.chatChannel = e.target.value;
  loadMessages();
});
document.getElementById('backToMainChatBtn')?.addEventListener('click', () => {
  state.chatChannel = 'group';
  document.getElementById('chatChannelSelect').value = 'group';
  loadMessages();
});
document.getElementById('toggleStickerBtn')?.addEventListener('click', () => document.getElementById('stickerTray')?.classList.toggle('hidden'));
document.getElementById('closeStickerTrayBtn')?.addEventListener('click', () => document.getElementById('stickerTray')?.classList.add('hidden'));
document.querySelectorAll('.quick-emoji').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById('chatInput');
    input.value = (input.value ? input.value + ' ' : '') + btn.dataset.emoji;
    input.focus();
  });
});

document.getElementById('chatForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const body = input.value.trim();
  if (!body) return;
  input.value = '';
  await sendChatMessage({ body, msg_type: 'text' });
});

document.getElementById('reelForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Saving...';

  const fd = new FormData(form);
  const selectedIds = [...form.querySelectorAll('input[name="assignee_ids"]:checked')].map((cb) => Number(cb.value));
  fd.delete('assignee_ids');
  fd.append('assignee_ids', JSON.stringify(selectedIds));

  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api('/api/reels', { method: 'POST', body: fd });
    form.reset();
    await loadReels();
    navigateTo('reels');
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      const videoFile = form.querySelector('input[name="video"]')?.files?.[0] || null;
      const coverFile = form.querySelector('input[name="cover"]')?.files?.[0] || null;
      const fields = {
        title: form.querySelector('[name="title"]').value.trim(),
        ceremony: form.querySelector('[name="ceremony"]').value,
        status: form.querySelector('[name="status"]').value,
        cast_size: form.querySelector('[name="cast_size"]').value,
        instagram_url: form.querySelector('[name="instagram_url"]').value.trim(),
        notes: form.querySelector('[name="notes"]').value.trim(),
        assignee_ids: selectedIds,
      };
      const localReel = {
        id: -Date.now(),
        ...fields,
        video_filename: '',
        cover_filename: '',
        thumbnail_url: '',
        assignees: state.people.filter((p) => selectedIds.includes(p.id)),
        _pending: true,
        _videoBlob: videoFile,
        _coverBlob: coverFile,
      };
      await OfflineStore.queueAdd({
        type: 'CREATE_REEL',
        fields,
        videoBlob: videoFile,
        videoName: videoFile ? videoFile.name : '',
        coverBlob: coverFile,
        coverName: coverFile ? coverFile.name : '',
        localReel,
      });
      state.reels = [localReel, ...state.reels];
      await OfflineStore.cacheSet('reels', state.reels);
      form.reset();
      renderReels();
      updateSyncBadge();
      navigateTo('reels');
    } else alert(err.message || 'Failed to save reel');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

const inspoModal = document.getElementById('inspoModal');
document.getElementById('openAddInspoBtn')?.addEventListener('click', () => inspoModal.classList.remove('hidden'));
document.getElementById('closeInspoModalBtn')?.addEventListener('click', () => inspoModal.classList.add('hidden'));
document.getElementById('cancelInspoModalBtn')?.addEventListener('click', () => inspoModal.classList.add('hidden'));

document.getElementById('inspoForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Saving...';
  const fd = new FormData(form);
  if (state.currentUserId) fd.append('added_by', String(state.currentUserId));

  try {
    if (!navigator.onLine) throw new TypeError('Offline');
    await api('/api/inspos', { method: 'POST', body: fd });
    form.reset();
    inspoModal.classList.add('hidden');
    await loadInspos();
  } catch (err) {
    if (isNetworkError(err)) {
      state.isOnline = false;
      const imageFile = form.querySelector('input[name="image"]')?.files?.[0] || null;
      const fields = {
        title: form.querySelector('[name="title"]').value.trim(),
        category: form.querySelector('[name="category"]').value,
        ceremony: form.querySelector('[name="ceremony"]').value,
        image_url: form.querySelector('[name="image_url"]').value.trim(),
        notes: form.querySelector('[name="notes"]').value.trim(),
        added_by: state.currentUserId || '',
      };
      const localInspo = { id: -Date.now(), ...fields, image_filename: '', _pending: true, _imageBlob: imageFile };
      await OfflineStore.queueAdd({ type: 'CREATE_INSPO', fields, imageBlob: imageFile, imageName: imageFile ? imageFile.name : '', localInspo });
      state.inspos = [localInspo, ...state.inspos];
      await OfflineStore.cacheSet('inspos', state.inspos);
      form.reset();
      inspoModal.classList.add('hidden');
      renderInspos();
      updateSyncBadge();
    } else alert(err.message || 'Failed to save inspo');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

// --- Auth & Google Sign-In ---
const authModal = document.getElementById('authModal');
document.getElementById('openAuthModalBtn')?.addEventListener('click', () => authModal.classList.remove('hidden'));
document.getElementById('closeAuthModalBtn')?.addEventListener('click', () => authModal.classList.add('hidden'));
document.getElementById('logoutBtn')?.addEventListener('click', () => {
  if (state.currentUserId && state.sessionToken && navigator.onLine) {
    api('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: state.currentUserId, token: state.sessionToken }),
    }).catch(() => {});
  }
  requireLogin('login');
});

async function handleGoogleCredentialResponse(response) {
  try {
    const person = await api('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential }),
    });
    setCurrentUser(person.id, person.session_token || '');
    authModal.classList.add('hidden');
    launchConfetti();
    await loadPeople();
    await loadMessages();
  } catch (err) {
    alert(err.message || 'Google Sign-In failed');
  }
}

async function initGoogleAuth() {
  try {
    const cfg = await api('/api/config');
    state.googleClientId = cfg.googleClientId || '';
    const btnContainer = document.getElementById('googleBtnContainer');
    if (state.googleClientId && window.google?.accounts?.id && btnContainer) {
      btnContainer.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: state.googleClientId,
        callback: handleGoogleCredentialResponse,
        auto_select: false,
      });
      window.google.accounts.id.renderButton(btnContainer, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 280,
      });
      if (!state.currentUserId) window.google.accounts.id.prompt();
    }
  } catch {
    // Offline
  }
}

document.getElementById('guestAuthForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('guestNameInput').value.trim();
  const email = document.getElementById('guestEmailInput').value.trim();
  const role = document.getElementById('guestRoleInput').value;
  if (!name) return;
  try {
    const person = await api('/api/auth/guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, role }),
    });
    setCurrentUser(person.id, person.session_token || '');
    document.getElementById('guestAuthForm').reset();
    authModal.classList.add('hidden');
    launchConfetti();
    await loadPeople();
    await loadMessages();
  } catch (err) {
    alert(err.message || 'Could not sign in');
  }
});

// Server Modal
const serverModal = document.getElementById('serverModal');
document.getElementById('openServerModalBtn')?.addEventListener('click', () => {
  document.getElementById('serverUrlInput').value = getApiBase();
  serverModal.classList.remove('hidden');
});
document.getElementById('closeServerModalBtn')?.addEventListener('click', () => serverModal.classList.add('hidden'));
document.getElementById('cancelServerModalBtn')?.addEventListener('click', () => serverModal.classList.add('hidden'));
document.getElementById('serverForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  localStorage.setItem('wedding_server_url', document.getElementById('serverUrlInput').value.trim().replace(/\/+$/, ''));
  serverModal.classList.add('hidden');
  location.reload();
});

// --- Offline Sync ---
async function syncPendingChanges() {
  if (state.isSyncing || !navigator.onLine) return;
  const queue = await OfflineStore.queueGetAll();
  if (queue.length === 0) {
    await updateSyncBadge();
    return;
  }
  state.isSyncing = true;
  await updateSyncBadge();

  for (const item of queue) {
    try {
      if (item.type === 'CREATE_REEL') {
        const fd = new FormData();
        for (const [k, v] of Object.entries(item.fields)) fd.append(k, k === 'assignee_ids' ? JSON.stringify(v) : v);
        if (item.videoBlob) fd.append('video', item.videoBlob, item.videoName || 'offline-video.mp4');
        if (item.coverBlob) fd.append('cover', item.coverBlob, item.coverName || 'offline-cover.jpg');
        await api('/api/reels', { method: 'POST', body: fd });
      } else if (item.type === 'UPDATE_STATUS') {
        await api(`/api/reels/${item.reelId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: item.status }),
        });
      } else if (item.type === 'DELETE_REEL') {
        await api(`/api/reels/${item.reelId}`, { method: 'DELETE' });
      } else if (item.type === 'CREATE_INSPO') {
        const fd = new FormData();
        for (const [k, v] of Object.entries(item.fields)) if (v !== null && v !== undefined) fd.append(k, v);
        if (item.imageBlob) fd.append('image', item.imageBlob, item.imageName || 'offline-inspo.jpg');
        await api('/api/inspos', { method: 'POST', body: fd });
      } else if (item.type === 'DELETE_INSPO') {
        await api(`/api/inspos/${item.inspoId}`, { method: 'DELETE' });
      } else if (item.type === 'CREATE_MESSAGE') {
        await api('/api/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
      }
      await OfflineStore.queueRemove(item.qid);
    } catch (err) {
      if (isNetworkError(err)) {
        state.isOnline = false;
        break;
      }
      await OfflineStore.queueRemove(item.qid);
    }
  }

  state.isSyncing = false;
  await loadPeople();
  await loadReels();
  await loadInspos();
  await loadMessages();
  await updateSyncBadge();
}

window.addEventListener('online', () => {
  state.isOnline = true;
  syncPendingChanges();
});
window.addEventListener('offline', () => {
  state.isOnline = false;
  updateSyncBadge();
});
document.getElementById('syncStatusBtn')?.addEventListener('click', syncPendingChanges);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
['click', 'keydown', 'touchstart'].forEach((evt) => window.addEventListener(evt, () => touchSession(false), { passive: true }));

(async function init() {
  const timedOut = isSessionExpired();
  if (timedOut) setCurrentUser(null);

  try {
    await verifyActiveSession();
    await syncPendingChanges();
    await loadPeople();
    await loadReels();
    await loadInspos();
    await loadMessages();
    await initGoogleAuth();
  } catch (err) {
    console.warn('Offline or server unreachable:', err);
  }

  if (timedOut) requireLogin('timeout');
  else if (!state.currentUserId) requireLogin('login');

  setTimeout(initGoogleAuth, 1200);
  setInterval(() => {
    if (isSessionExpired()) requireLogin('timeout');
    if (navigator.onLine) {
      verifyActiveSession().catch(() => {});
      syncPendingChanges().catch(() => {});
      loadMessages().catch(() => {});
    }
  }, 4000);
})();
