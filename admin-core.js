(function (window) {
  const SUPABASE_URL = 'https://zqwilzhwiwrqgjyptfoo.supabase.co';
  const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpxd2lsemh3aXdycWdqeXB0Zm9vIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MTk5Mzg1OTYsImV4cCI6MjAzNTUxNDU5Nn0.uWuBgX2d6PSiaveuAVBj-h6h6efHIiWIRGrsW0MH0qQ';
  const STORAGE_BUCKET = 'location-images';
  const AUDIO_BUCKET = 'location-audio';
  const STUDIO_VOICES_URL = 'https://studio.speechify.com/voices';
  const LOGIN_URL = '/admin-login';

  function gid(id) {
    return document.getElementById(id);
  }

  function qsa(selector, root = document) {
    return root.querySelectorAll(selector);
  }

  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem('jrn_session'));
    } catch (err) {
      return null;
    }
  }

  function clearSession() {
    sessionStorage.removeItem('jrn_session');
  }

  function getAuthToken() {
    const session = getSession();
    return session?.access_token || null;
  }

  function requireSession() {
    const session = getSession();

    if (!session || !session.access_token) {
      window.location.href = LOGIN_URL;
      return false;
    }

    if (session.expires_at && Date.now() / 1000 > session.expires_at - 60) {
      clearSession();
      window.location.href = LOGIN_URL;
      return false;
    }

    return true;
  }

  function signOut() {
    clearSession();
    window.location.href = LOGIN_URL;
  }

  async function isAdmin() {
    try {
      return (await sbFetch('rpc/is_admin', { method: 'POST', body: '{}' })) === true;
    } catch (err) {
      return false;
    }
  }

  async function requireAdmin() {
    if (!requireSession()) return false;
    if (await isAdmin()) return true;

    clearSession();
    window.location.href = `${LOGIN_URL}?denied=1`;
    return false;
  }

  function authHeaders(extra = {}) {
    const token = getAuthToken();

    return {
      apikey: SUPABASE_ANON,
      Authorization: `Bearer ${token || SUPABASE_ANON}`,
      ...extra,
    };
  }

  async function sbFetch(path, opts = {}) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...opts,
      headers: authHeaders({
        'Content-Type': 'application/json',
        Prefer: opts.prefer || 'return=representation',
        ...opts.headers,
      }),
    });

    if (!res.ok) {
      if (res.status === 401) {
        clearSession();
        window.location.href = LOGIN_URL;
        return;
      }

      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase error ${res.status}: ${errText}`);
    }

    if (res.status === 204) return null;
    return res.json();
  }

  async function countRows(table) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=id`, {
      method: 'HEAD',
      headers: authHeaders({ Prefer: 'count=exact' }),
    });

    return Number((res.headers.get('content-range') || '').split('/')[1]) || 0;
  }

  async function uploadFile(file, folder = 'profile', bucket = STORAGE_BUCKET, fallbackExt = 'bin') {
    const ext = (file.name.split('.').pop() || fallbackExt).toLowerCase();
    const filePath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${bucket}/${filePath}`,
      {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': file.type || 'application/octet-stream' }),
        body: file,
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Upload failed${errText ? `: ${errText}` : ''}`);
    }

    return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${filePath}`;
  }

  function uploadImage(file, folder = 'profile') {
    return uploadFile(file, folder, STORAGE_BUCKET, 'jpg');
  }

  function uploadAudio(file) {
    return uploadFile(file, 'uploads', AUDIO_BUCKET, 'mp3');
  }

  function ensureAudioControl() {
    if (gid('audio-upload-row')) return;

    const field = gid('f-speechify');
    if (!field) return;

    const label = field.parentElement.querySelector('label');
    if (label) label.textContent = 'Narration audio';
    const hint = field.parentElement.querySelector('.field-hint');
    if (hint) hint.textContent = 'Upload an MP3, or paste a URL.';

    const row = document.createElement('div');
    row.id = 'audio-upload-row';
    row.style.cssText = 'display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap;';
    row.innerHTML =
      '<input type="file" id="audio-file-input" accept="audio/mpeg,.mp3" style="display:none">' +
      '<button type="button" id="audio-upload-btn" class="btn btn-secondary">Upload MP3</button>' +
      '<span id="audio-upload-status" style="font-size:13px;opacity:.7"></span>' +
      '<audio id="audio-preview" controls preload="none" style="display:none;height:32px;flex:1;min-width:180px"></audio>';

    field.insertAdjacentElement('afterend', row);

    const studio = document.createElement('div');
    studio.id = 'audio-studio-row';
    studio.style.cssText = 'display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap;';
    studio.innerHTML =
      '<button type="button" id="audio-copy-btn" class="btn btn-secondary">Copy description</button>' +
      `<a href="${STUDIO_VOICES_URL}" target="_blank" rel="noopener" class="btn btn-secondary">Open Speechify</a>` +
      '<span style="font-size:13px;opacity:.7;flex-basis:100%">To make narration: copy the description, open Speechify, click Use Voice on Default Journez Voice (M), paste, click Download, then upload the MP3 here.</span>';
    row.insertAdjacentElement('afterend', studio);

    gid('audio-copy-btn').addEventListener('click', async () => {
      const text = (gid('f-desc')?.value || '').trim();
      if (!text) {
        showToast('Add a description first', 'error');
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        showToast('Description copied');
      } catch (e) {
        showToast('Could not copy. Select the description and copy it by hand.', 'error');
      }
    });

    gid('audio-upload-btn').addEventListener('click', () => gid('audio-file-input').click());
    gid('audio-file-input').addEventListener('change', e => {
      handleAudioFile(e.target.files[0]);
      e.target.value = '';
    });
    field.addEventListener('input', () => setAudioPreview(field.value.trim()));
  }

  function setAudioPreview(url) {
    const player = gid('audio-preview');
    if (!player) return;

    if (url) {
      player.src = url;
      player.style.display = '';
    } else {
      player.removeAttribute('src');
      player.style.display = 'none';
    }
  }

  function setAudioField(url) {
    ensureAudioControl();
    gid('f-speechify').value = url || '';
    if (gid('audio-upload-status')) gid('audio-upload-status').textContent = '';
    setAudioPreview(url);
  }

  async function handleAudioFile(file) {
    if (!file) return;

    if (!/mpeg|mp3/i.test(file.type) && !/\.mp3$/i.test(file.name)) {
      showToast('Audio must be an MP3', 'error');
      return;
    }

    const status = gid('audio-upload-status');
    status.textContent = `Uploading ${file.name}...`;

    try {
      const url = await uploadAudio(file);
      gid('f-speechify').value = url;
      setAudioPreview(url);
      status.textContent = file.name;
    } catch (e) {
      status.textContent = '';
      showToast('Audio upload failed: ' + e.message, 'error');
    }
  }

  function generateSlug(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  function showToast(message, type = 'success') {
    const wrap = gid('toast-wrap');

    if (!wrap) {
      console.log(`[${type}] ${message}`);
      return;
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    wrap.appendChild(toast);

    setTimeout(() => toast.remove(), 3500);
  }

  function openModal(modalId) {
    const modal = typeof modalId === 'string' ? gid(modalId) : modalId;
    if (!modal) return;
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalId) {
    const modal = typeof modalId === 'string' ? gid(modalId) : modalId;
    if (!modal) return;
    modal.classList.remove('open');
    document.body.style.overflow = '';
  }

  function updateBadges(locationCount, eventCount) {
    const apply = () => {
      const locationBadge = gid('nav_badge');
      const eventBadge = gid('nav_badge_events');

      if (locationBadge) locationBadge.textContent = String(locationCount ?? 0);
      if (eventBadge) eventBadge.textContent = String(eventCount ?? 0);
    };

    apply();
    setTimeout(apply, 500);
  }

  let lastActionTime = null;

  function updateLastUpdated(isoString) {
    if (isoString) lastActionTime = isoString;

    const date = isoString ? new Date(isoString) : new Date();
    const dateText = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    const timeText = date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    const isToday = date.toDateString() === new Date().toDateString();

    document.querySelectorAll('[class*="card_component"]').forEach((card) => {
      const label = card.querySelector('[class*="card_label"]');
      if (!label) return;
      if (!label.textContent.trim().toUpperCase().includes('LAST UPDATED')) return;

      const value = card.querySelector('[class*="card_value"]');
      const sub = card.querySelector('[class*="card_sub"]');

      if (value) value.textContent = isToday ? 'Today' : dateText;
      if (sub) sub.textContent = isToday ? timeText : `${dateText}, ${timeText}`;
    });
  }

  function getLastActionTime() {
    return lastActionTime;
  }

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
  }

  /* Blocks javascript:/data: URLs from reaching an href we render */
  function safeUrl(url) {
    const u = String(url ?? '').trim();
    return /^https?:\/\//i.test(u) ? u : '';
  }

  function debounce(fn, wait = 150) {
    let timer;

    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  const CITIES = [];

  function getCities() {
    return CITIES;
  }

  function setCities(list) {
    CITIES.length = 0;
    (list || []).forEach(c => CITIES.push(c));
    return CITIES;
  }

  const REGIONS = [];

  function getRegions() {
    return REGIONS;
  }

  function setRegions(list) {
    REGIONS.length = 0;
    (list || []).forEach(r => REGIONS.push(r));
    return REGIONS;
  }

  function findRegion(name) {
    const n = (name || '').trim().toLowerCase();
    if (!n) return null;
    return REGIONS.find(r => r.name.toLowerCase() === n || r.slug === n) || null;
  }

  function getCityName(cityId) {
    const c = CITIES.find(c => c.id === cityId);
    return c ? c.name : '—';
  }

  async function getOrCreateCity(name, lat, lng, regionName) {
    if (!name || name === '__new__') return null;

    const region = findRegion(regionName);
    const ex = CITIES.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (ex) {
      if (region && !ex.region_id) {
        await sbFetch(`cities?id=eq.${ex.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ region_id: region.id })
        });
        ex.region_id = region.id;
      }
      return ex.id;
    }

    const res = await sbFetch('cities', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        slug: generateSlug(name),
        latitude: lat || 0,
        longitude: lng || 0,
        region_id: region?.id || null
      })
    });

    const city = Array.isArray(res) ? res[0] : res;

    if (city?.id) {
      CITIES.push(city);

      ['f-city', 'city-select'].forEach(id => {
        const s = gid(id);
        if (!s) return;

        const o = document.createElement('option');
        o.value = city.id;
        o.textContent = city.name;
        s.insertBefore(o, s.querySelector('option[value="__new__"]'));
      });

      return city.id;
    }

    return null;
  }

  function toggleNewCity(sel) {
    const n = gid('f-new-city');
    if (!n) return;

    if (sel.value === '__new__') {
      n.style.display = '';
      n.focus();
    } else {
      n.style.display = 'none';
      n.value = '';
    }
  }

  function switchImgTab(field, mode, btn) {
    const tabs = btn.closest('.img-tabs').querySelectorAll('.img-tab');
    tabs.forEach(t => t.classList.remove('active'));
    btn.classList.add('active');

    gid(`${field}-upload-panel`).style.display = mode === 'upload' ? '' : 'none';
    gid(`${field}-url-panel`).style.display = mode === 'url' ? '' : 'none';
  }

  let profileImageUrl = null;

  const REMOVE_BTN = '<button class="img-preview-remove" onclick="clearProfileImage()"><svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path d="M6 18L18 6M6 6l12 12"/></svg></button>';

  function getProfileImageUrl() {
    return profileImageUrl;
  }

  function setProfilePreview(url) {
    profileImageUrl = url;
    gid('profile-drop-zone').style.display = 'none';
    gid('profile-preview').style.display = '';
    gid('profile-preview').innerHTML = `<div class="img-preview"><img src="${esc(url)}" alt="Profile"><span class="img-preview-name">Current profile image</span>${REMOVE_BTN}</div>`;
  }

  function clearProfileImage() {
    profileImageUrl = null;
    gid('profile-preview').style.display = 'none';
    gid('profile-preview').innerHTML = '';
    gid('profile-drop-zone').style.display = '';
    gid('profile-file-input').value = '';
  }

  async function handleProfileFile(file) {
    if (!file) return;

    const preview = gid('profile-preview');
    const dropZone = gid('profile-drop-zone');

    preview.innerHTML = `<div class="img-uploading"><div class="loading-spinner"></div>Uploading...</div>`;
    preview.style.display = '';
    dropZone.style.display = 'none';

    try {
      profileImageUrl = await uploadImage(file, 'profile');
      preview.innerHTML = `<div class="img-preview"><img src="${esc(profileImageUrl)}" alt="Profile"><span class="img-preview-name">${esc(file.name)}</span>${REMOVE_BTN}</div>`;
    } catch (e) {
      showToast('Image upload failed: ' + e.message, 'error');
      preview.style.display = 'none';
      dropZone.style.display = '';
      profileImageUrl = null;
    }
  }

  window.JournezAdminCore = {
    gid,
    qsa,
    esc,
    safeUrl,
    debounce,
    countRows,
    getCities,
    setCities,
    getCityName,
    getRegions,
    setRegions,
    findRegion,
    getOrCreateCity,
    toggleNewCity,
    switchImgTab,
    getProfileImageUrl,
    setProfilePreview,
    clearProfileImage,
    handleProfileFile,
    getSession,
    clearSession,
    getAuthToken,
    requireSession,
    isAdmin,
    requireAdmin,
    signOut,
    sbFetch,
    uploadImage,
    uploadAudio,
    setAudioField,
    generateSlug,
    showToast,
    openModal,
    closeModal,
    updateBadges,
    updateLastUpdated,
    getLastActionTime,
  };
})(window);
