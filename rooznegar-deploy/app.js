(function () {
  'use strict';

  const STORAGE_KEY = 'rooznegar_planner_v1';
  const IDB_NAME = 'rooznegar_media_db';
  const IDB_STORE = 'sounds';

  const CATEGORIES = [
    { id: 'work', label: 'کاری', color: '#3b6fd8' },
    { id: 'personal', label: 'شخصی', color: '#7a52cc' },
    { id: 'study', label: 'درسی', color: '#1a8a9e' },
    { id: 'health', label: 'سلامتی', color: '#4d8b55' },
    { id: 'finance', label: 'مالی', color: '#c27816' },
  ];

  const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

  const PRIORITY_LABELS = {
    high: 'فوری و مهم',
    medium: 'عادی',
    low: 'کم‌اهمیت',
  };

  const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

  const REPEAT_LABELS = {
    none: '',
    daily: 'هر روز',
    weekly: 'هر هفته',
    monthly: 'هر ماه',
  };

  const SVG_PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>';
  const SVG_PAUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
  const SVG_CHECK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const SVG_EDIT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const SVG_TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>';
  const SVG_CLOSE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  let editSubtasksDraft = [];
  let cachedCustomAudioUrl = '';

  const today = Jalali.getTodayJalaali();

  const defaultData = {
    theme: 'light',
    minimalMode: false,
    sidebarCollapsed: false,
    pomodoroMinutes: 25,
    lastBackupAt: Date.now(),
    notificationSound: { preset: 'chime', customName: '' },
    tasks: [],
    deletedIds: {},
    notes: {},
    focuses: {},
    habits: [
      { id: 'h1', name: 'مطالعه روزانه', completedDates: {} },
      { id: 'h2', name: 'ورزش یا پیاده‌روی', completedDates: {} },
      { id: 'h3', name: 'نوشیدن آب کافی', completedDates: {} },
    ],
  };

  function sanitizeTask(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string') return null;
    const title = raw.title.trim().slice(0, 300);
    if (!title) return null;
    const cat = CATEGORY_MAP[raw.category] ? raw.category : 'work';
    const prio = PRIORITY_LABELS[raw.priority] ? raw.priority : 'medium';
    const rep = ['none', 'daily', 'weekly', 'monthly'].includes(raw.repeat) ? raw.repeat : 'none';
    const rem = ['none', '0', '10', '30'].includes(String(raw.reminder)) ? String(raw.reminder) : 'none';
    const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(raw.dateKey || '') ? raw.dateKey : todayKey();

    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      title,
      time: /^\d{2}:\d{2}$/.test(raw.time || '') ? raw.time : '',
      endTime: /^\d{2}:\d{2}$/.test(raw.endTime || '') ? raw.endTime : '',
      category: cat,
      priority: prio,
      repeat: rep,
      reminder: rem,
      note: typeof raw.note === 'string' ? raw.note.slice(0, 2000) : '',
      subtasks: Array.isArray(raw.subtasks)
        ? raw.subtasks
            .filter((s) => s && typeof s.text === 'string' && s.text.trim())
            .map((s) => ({ id: String(s.id || uid()), text: s.text.trim().slice(0, 200), done: Boolean(s.done) }))
        : [],
      done: Boolean(raw.done),
      completedDates: raw.completedDates && typeof raw.completedDates === 'object' ? raw.completedDates : {},
      pomodoroCount: Number(raw.pomodoroCount) || 0,
      dateKey,
      createdAt: Number(raw.createdAt) || Date.now(),
    };
  }

  function safePlainObject(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    const out = {};
    for (const k of Object.keys(obj)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = obj[k];
    }
    return out;
  }

  function sanitizePlannerData(parsed) {
    if (!parsed || typeof parsed !== 'object') return structuredClone(defaultData);
    const deletedIds = safePlainObject(parsed.deletedIds);
    const tasks = Array.isArray(parsed.tasks)
      ? parsed.tasks.map(sanitizeTask).filter((t) => t && !deletedIds[t.id])
      : [];
    const habits = Array.isArray(parsed.habits)
      ? parsed.habits
          .filter((h) => h && typeof h.name === 'string' && h.name.trim())
          .map((h) => ({
            id: String(h.id || uid()),
            name: h.name.trim().slice(0, 120),
            completedDates: safePlainObject(h.completedDates),
          }))
      : structuredClone(defaultData.habits);

    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      minimalMode: Boolean(parsed.minimalMode),
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      pomodoroMinutes: Math.max(1, Math.min(180, Number(parsed.pomodoroMinutes) || 25)),
      lastBackupAt: Number(parsed.lastBackupAt) || Date.now(),
      notificationSound:
        parsed.notificationSound && typeof parsed.notificationSound === 'object'
          ? {
              preset: String(parsed.notificationSound.preset || 'chime'),
              customName: String(parsed.notificationSound.customName || ''),
            }
          : { preset: 'chime', customName: '' },
      tasks,
      deletedIds,
      notes: safePlainObject(parsed.notes),
      focuses: safePlainObject(parsed.focuses),
      habits,
    };
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultData);
      return sanitizePlannerData(JSON.parse(raw));
    } catch {
      return structuredClone(defaultData);
    }
  }

  let state = {
    data: loadData(),
    selectedDate: { ...today },
    miniCalMonth: { jy: today.jy, jm: today.jm },
    view: 'daily',
    categoryFilter: 'all',
    statusFilter: 'all',
    priorityFilter: 'all',
    searchQuery: '',
    lastAddedTaskId: null,
  };

  const PIN_STORAGE_KEY = 'rooznegar_sync_pin';
  const PENDING_SYNC_KEY = 'rooznegar_pending_sync';
  const CLOUD_SYNC_KEY = 'rooznegar_cloud_sync';
  let serverSyncEnabled = false;
  let lastKnownServerUpdatedAt = 0;
  let syncLoopStarted = false;

  function getCloudConfig() {
    try {
      const raw = localStorage.getItem(CLOUD_SYNC_KEY);
      if (!raw) return { binId: '', apiKey: '', passphrase: '' };
      const p = JSON.parse(raw);
      return {
        binId: String(p.binId || '').trim(),
        apiKey: String(p.apiKey || '').trim(),
        passphrase: String(p.passphrase || ''),
      };
    } catch {
      return { binId: '', apiKey: '', passphrase: '' };
    }
  }

  function hasCloudConfig() {
    const c = getCloudConfig();
    return Boolean(c.binId && c.apiKey);
  }

  // ---------- Client-Side AES-256-GCM Encryption (E2EE) ----------
  function bytesToBase64(bytes) {
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function deriveAesKey(passphrase, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptWithPassphrase(plainText, passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt);
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(plainText)
    );
    return {
      _e2ee: 1,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipher)),
    };
  }

  async function decryptWithPassphrase(payload, passphrase) {
    if (!payload || !payload._e2ee) return payload;
    if (!passphrase) throw new Error('رمز رمزنگاری وارد نشده است');
    const salt = base64ToBytes(payload.salt);
    const iv = base64ToBytes(payload.iv);
    const ct = base64ToBytes(payload.ct);
    const key = await deriveAesKey(passphrase, salt);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function hasPendingSync() {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  }

  function setPendingSync(flag) {
    if (flag) localStorage.setItem(PENDING_SYNC_KEY, '1');
    else localStorage.removeItem(PENDING_SYNC_KEY);
  }

  function syncFetch(url, options = {}) {
    const pin = localStorage.getItem(PIN_STORAGE_KEY) || '';
    const headers = { ...(options.headers || {}), 'X-Planner-Pin': pin };
    return fetch(url, { ...options, headers });
  }

  function saveData() {
    try {
      state.data._updatedAt = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
      if (window.location.protocol !== 'file:') {
        setPendingSync(true);
        if (serverSyncEnabled && navigator.onLine) {
          pushDataToServer(state.data);
        } else if (hasCloudConfig() && navigator.onLine) {
          pushDataToCloud(state.data);
        } else if (hasCloudConfig() || serverSyncEnabled) {
          updateSaveStatusText('آفلاین — در انتظار اتصال برای همگام‌سازی');
        }
      }
      flashSaveBadge();
    } catch (err) {
      console.error('Failed to save planner data:', err);
    }
  }

  async function pushDataToCloud(data) {
    const cfg = getCloudConfig();
    if (!cfg.binId || !cfg.apiKey) return false;
    try {
      const payload = cfg.passphrase
        ? await encryptWithPassphrase(JSON.stringify(data), cfg.passphrase)
        : data;
      const res = await fetch(`https://api.jsonbin.io/v3/b/${encodeURIComponent(cfg.binId)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Master-Key': cfg.apiKey,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setPendingSync(false);
        updateSaveStatusText(cfg.passphrase ? 'همگام‌سازی ابری رمزنگاری‌شده فعال است' : 'همگام‌سازی ابری فعال است');
        return true;
      }
      setPendingSync(true);
      return false;
    } catch {
      setPendingSync(true);
      return false;
    }
  }

  async function syncWithCloudNow(showFeedback = false) {
    const cfg = getCloudConfig();
    if (!cfg.binId || !cfg.apiKey || !navigator.onLine) return;
    try {
      const res = await fetch(`https://api.jsonbin.io/v3/b/${encodeURIComponent(cfg.binId)}/latest`, {
        headers: { 'X-Master-Key': cfg.apiKey },
      });
      if (!res.ok) {
        if (showFeedback) showToast('خطا در اتصال به سرویس ابری (شناسه یا کلید را بررسی کنید)');
        return;
      }
      const json = await res.json();
      const rawRecord = json && json.record ? json.record : null;
      let remoteData = null;

      if (rawRecord && rawRecord._e2ee) {
        remoteData = await decryptWithPassphrase(rawRecord, cfg.passphrase);
      } else if (rawRecord && Array.isArray(rawRecord.tasks)) {
        remoteData = rawRecord;
      }

      if (remoteData && Array.isArray(remoteData.tasks)) {
        const sanitizedRemote = sanitizePlannerData(remoteData);
        const hadPending = hasPendingSync();
        const remoteTs = remoteData._updatedAt || 0;
        const localTs = state.data._updatedAt || 0;

        if (hadPending || localTs > remoteTs) {
          state.data = mergePlannerData(state.data, sanitizedRemote);
          state.data._updatedAt = Date.now();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
          await pushDataToCloud(state.data);
          applyLayoutPrefs();
          renderAll();
        } else if (remoteTs > localTs || state.data.tasks.length === 0) {
          state.data = sanitizedRemote;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
          applyLayoutPrefs();
          renderAll();
        }
      } else {
        await pushDataToCloud(state.data);
      }

      updateSaveStatusText(cfg.passphrase ? 'همگام‌سازی ابری رمزنگاری‌شده فعال است' : 'همگام‌سازی ابری فعال است');
      if (showFeedback) showToast('همگام‌سازی ابری با موفقیت انجام شد');
    } catch (err) {
      if (showFeedback) showToast(err.message || 'خطا در رمزگشایی یا اتصال ابری');
    }
  }

  async function pushDataToServer(data) {
    try {
      const res = await syncFetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.updatedAt) lastKnownServerUpdatedAt = json.updatedAt;
        setPendingSync(false);
        return true;
      }
      setPendingSync(true);
      return false;
    } catch {
      setPendingSync(true);
      serverSyncEnabled = false;
      updateSaveStatusText('آفلاین — در انتظار اتصال برای همگام‌سازی');
      return false;
    }
  }

  async function syncWithServerNow(allowPrompt = false) {
    if (window.location.protocol === 'file:' || !navigator.onLine) return;
    try {
      let res = await syncFetch('/api/data');
      if (res.status === 401) {
        if (!allowPrompt) return;
        const entered = prompt('برای همگام‌سازی امن، کد ۶ رقمی نمایش‌داده‌شده در پنجره سرور را وارد کنید:');
        if (!entered) return;
        localStorage.setItem(PIN_STORAGE_KEY, entered.trim());
        res = await syncFetch('/api/data');
        if (res.status === 401) {
          localStorage.removeItem(PIN_STORAGE_KEY);
          showToast('کد همگام‌سازی اشتباه است');
          return;
        }
      }
      if (!res.ok) return;
      const json = await res.json();
      if (!json.ok) return;

      const wasOffline = !serverSyncEnabled;
      const hadPending = hasPendingSync();
      serverSyncEnabled = true;

      if (json.data && Array.isArray(json.data.tasks)) {
        const serverTs = json.data._updatedAt || 0;
        if (hadPending) {
          state.data = mergePlannerData(state.data, sanitizePlannerData(json.data));
          state.data._updatedAt = Date.now();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
          await pushDataToServer(state.data);
          applyLayoutPrefs();
          renderAll();
          if (wasOffline) showToast('تغییرات آفلاین با موفقیت همگام‌سازی شدند');
        } else if (serverTs > lastKnownServerUpdatedAt || state.data.tasks.length === 0) {
          state.data = sanitizePlannerData(json.data);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
          lastKnownServerUpdatedAt = serverTs;
          applyLayoutPrefs();
          renderAll();
        }
      } else {
        await pushDataToServer(state.data);
      }

      updateSaveStatusText('همگام‌سازی امن فعال است');
    } catch {
      serverSyncEnabled = false;
      if (hasPendingSync()) {
        updateSaveStatusText('آفلاین — در انتظار اتصال برای همگام‌سازی');
      }
    }
  }

  async function initServerSync() {
    if (window.location.protocol === 'file:') return;
    await syncWithServerNow(true);
    if (!serverSyncEnabled && hasCloudConfig()) {
      await syncWithCloudNow(false);
    }
    if (!syncLoopStarted) {
      syncLoopStarted = true;
      const runActiveSync = () => {
        if (serverSyncEnabled) syncWithServerNow(false);
        else if (hasCloudConfig()) syncWithCloudNow(false);
        else syncWithServerNow(false);
      };
      window.addEventListener('online', runActiveSync);
      window.addEventListener('offline', () => {
        serverSyncEnabled = false;
        updateSaveStatusText('آفلاین — در انتظار اتصال برای همگام‌سازی');
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) runActiveSync();
      });
      window.addEventListener('focus', runActiveSync);
    }
  }

  function updateSaveStatusText(text) {
    const el = document.getElementById('saveStatus');
    if (el) el.innerHTML = `<span class="save-dot" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  }

  let saveTimer = null;
  function flashSaveBadge() {
    updateSaveStatusText('تغییرات ذخیره شد');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      updateSaveStatusText(serverSyncEnabled ? 'همگام‌سازی زنده فعال است' : 'ذخیره خودکار فعال است');
    }, 1800);
  }

  // ---------- IndexedDB for Custom Notification Audio ----------
  function openMediaDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCustomAudioToDb(dataUrl) {
    cachedCustomAudioUrl = dataUrl;
    try {
      const db = await openMediaDb();
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, 'custom_notification');
    } catch {
      // Fallback kept in memory
    }
  }

  async function loadCustomAudioFromDb() {
    try {
      const db = await openMediaDb();
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get('custom_notification');
      req.onsuccess = () => {
        if (typeof req.result === 'string') cachedCustomAudioUrl = req.result;
      };
    } catch {
      // Ignore
    }
  }

  // ---------- Helpers ----------
  function applyLayoutPrefs() {
    document.documentElement.setAttribute('data-theme', state.data.theme);
    document.body.classList.toggle('minimal-mode', Boolean(state.data.minimalMode));
    document.body.classList.toggle('sidebar-collapsed', Boolean(state.data.sidebarCollapsed));

    const minBtn = document.getElementById('minimalModeBtn');
    if (minBtn) {
      minBtn.classList.toggle('active', Boolean(state.data.minimalMode));
      minBtn.setAttribute('aria-pressed', String(Boolean(state.data.minimalMode)));
    }
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function selectedKey() {
    const { jy, jm, jd } = state.selectedDate;
    return Jalali.toDateKey(jy, jm, jd);
  }

  function todayKey() {
    return Jalali.toDateKey(today.jy, today.jm, today.jd);
  }

  function getCategoryColor(catId) {
    return (CATEGORY_MAP[catId] || CATEGORIES[0]).color;
  }

  function getCategoryLabel(catId) {
    return (CATEGORY_MAP[catId] || CATEGORIES[0]).label;
  }

  // ---------- Toast / Undo ----------
  function showToast(message, undoFn) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    if (typeof undoFn === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-undo-btn';
      btn.textContent = 'بازگردانی';
      btn.addEventListener('click', () => {
        undoFn();
        toast.remove();
      });
      toast.appendChild(btn);
    }
    container.appendChild(toast);
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 5000);
  }

  function downloadBackupFile(filenamePrefix = 'rooznegar-backup') {
    const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenamePrefix}-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    state.data.lastBackupAt = Date.now();
    saveData();
    checkBackupReminder();
  }

  function checkBackupReminder() {
    const el = document.getElementById('backupReminder');
    if (!el) return;
    const daysSince = (Date.now() - (state.data.lastBackupAt || 0)) / 86400000;
    el.classList.toggle('is-hidden', daysSince < 7);
  }

  // ---------- Dynamic Categories ----------
  function populateCategoriesUI() {
    const quickSel = document.getElementById('quickTaskCategory');
    const editSel = document.getElementById('editTaskCategory');
    const filterSel = document.getElementById('categoryFilterSelect');

    const optionsHtml = CATEGORIES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    if (quickSel) quickSel.innerHTML = optionsHtml;
    if (editSel) editSel.innerHTML = optionsHtml;
    if (filterSel) filterSel.innerHTML = '<option value="all">همه دسته‌بندی‌ها</option>' + optionsHtml;
  }

  // ---------- Recurrence & Filtering ----------
  function doesTaskOccurOn(task, dateKey) {
    if (task.dateKey === dateKey) return true;
    const rep = task.repeat || 'none';
    if (rep === 'none' || dateKey < task.dateKey) return false;
    const origin = Jalali.parseDateKey(task.dateKey);
    const target = Jalali.parseDateKey(dateKey);
    if (rep === 'daily') return true;
    if (rep === 'weekly') {
      return (
        Jalali.getPersianWeekday(origin.jy, origin.jm, origin.jd) ===
        Jalali.getPersianWeekday(target.jy, target.jm, target.jd)
      );
    }
    if (rep === 'monthly') return origin.jd === target.jd;
    return false;
  }

  function isTaskDoneOn(task, dateKey) {
    if (!task.repeat || task.repeat === 'none') return Boolean(task.done);
    return Boolean(task.completedDates && task.completedDates[dateKey]);
  }

  function getFilteredTasksForDate(dateKey) {
    const q = state.searchQuery.trim().toLowerCase();
    return state.data.tasks
      .filter((t) => {
        if (!doesTaskOccurOn(t, dateKey)) return false;
        if (state.categoryFilter !== 'all' && t.category !== state.categoryFilter) return false;
        if (state.priorityFilter !== 'all' && t.priority !== state.priorityFilter) return false;
        const done = isTaskDoneOn(t, dateKey);
        if (state.statusFilter === 'pending' && done) return false;
        if (state.statusFilter === 'done' && !done) return false;
        if (q && !t.title.toLowerCase().includes(q) && !(t.note || '').toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map((t) => ({ ...t, _effectiveDone: isTaskDoneOn(t, dateKey) }))
      .sort((a, b) => {
        if (a._effectiveDone !== b._effectiveDone) return a._effectiveDone ? 1 : -1;
        if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
        if (a.time && !b.time) return -1;
        if (!a.time && b.time) return 1;
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      });
  }

  // ---------- Render Sidebar ----------
  function renderMiniCalendar() {
    const { jy, jm } = state.miniCalMonth;
    document.getElementById('miniCalTitle').textContent =
      `${Jalali.PERSIAN_MONTHS[jm - 1]} ${Jalali.toPersianDigits(jy)}`;

    const container = document.getElementById('miniCalDays');
    container.innerHTML = '';

    const firstWeekday = Jalali.getPersianWeekday(jy, jm, 1);
    const daysInMonth = Jalali.jalaaliMonthLength(jy, jm);
    const selK = selectedKey();
    const todK = todayKey();
    const taskDateSet = new Set(state.data.tasks.filter((t) => !t.done).map((t) => t.dateKey));

    for (let i = 0; i < firstWeekday; i++) {
      const empty = document.createElement('div');
      empty.className = 'mini-day empty';
      container.appendChild(empty);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const key = Jalali.toDateKey(jy, jm, d);
      const wd = Jalali.getPersianWeekday(jy, jm, d);
      const ev = Jalali.getJalaliEvent(jm, d);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-day';
      if (wd === 6 || (ev && ev.holiday)) btn.classList.add('friday');
      if (ev) btn.title = ev.title;
      if (key === todK) btn.classList.add('today');
      if (key === selK) btn.classList.add('selected');
      if (taskDateSet.has(key)) btn.classList.add('has-tasks');
      btn.setAttribute('aria-label', Jalali.formatJalaliFull(jy, jm, d));
      btn.textContent = Jalali.toPersianDigits(d);
      btn.addEventListener('click', () => {
        state.selectedDate = { jy, jm, jd: d };
        renderAll();
        closeMobileSidebar();
      });
      container.appendChild(btn);
    }
  }

  function renderProgress() {
    const key = selectedKey();
    const dayTasks = state.data.tasks.filter((t) => doesTaskOccurOn(t, key));
    const total = dayTasks.length;
    const done = dayTasks.filter((t) => isTaskDoneOn(t, key)).length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);

    const circumference = 2 * Math.PI * 22;
    const offset = circumference - (pct / 100) * circumference;

    document.getElementById('progressRingFill').style.strokeDashoffset = offset.toFixed(2);
    document.getElementById('progressPct').textContent = `${Jalali.toPersianDigits(pct)}٪`;
    document.getElementById('progressDesc').textContent =
      `${Jalali.toPersianDigits(done)} از ${Jalali.toPersianDigits(total)} کار انجام شده`;

    const wrap = document.getElementById('progressRingWrap');
    if (wrap) wrap.setAttribute('aria-valuenow', String(pct));
  }

  function renderPomodoroTaskSelect() {
    const sel = document.getElementById('pomoTaskSelect');
    if (!sel) return;
    const prev = sel.value;
    const key = selectedKey();
    const pending = state.data.tasks.filter((t) => doesTaskOccurOn(t, key) && !isTaskDoneOn(t, key));
    sel.innerHTML =
      '<option value="">تمرکز آزاد (بدون اتصال به کار)</option>' +
      pending.map((t) => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join('');
    if (pending.some((t) => t.id === prev)) sel.value = prev;
  }

  function computeHabitStreak(habit) {
    let streak = 0;
    let cursor = { ...state.selectedDate };
    for (let i = 0; i < 365; i++) {
      const k = Jalali.toDateKey(cursor.jy, cursor.jm, cursor.jd);
      if (habit.completedDates && habit.completedDates[k]) {
        streak++;
        cursor = Jalali.addDaysJalaali(cursor.jy, cursor.jm, cursor.jd, -1);
      } else {
        break;
      }
    }
    return streak;
  }

  function renderHabits() {
    const list = document.getElementById('habitList');
    const key = selectedKey();
    list.innerHTML = '';

    if (state.data.habits.length === 0) {
      list.innerHTML = '<div style="font-size:12px;color:var(--text-muted);text-align:center;padding:8px;">عادت جدیدی اضافه کنید</div>';
      return;
    }

    state.data.habits.forEach((h, index) => {
      const isDone = Boolean(h.completedDates && h.completedDates[key]);
      const streak = computeHabitStreak(h);

      const item = document.createElement('div');
      item.className = 'habit-item' + (isDone ? ' done' : '');
      item.innerHTML = `
        <div class="habit-left" role="button" tabindex="0">
          <span class="habit-check">${isDone ? SVG_CHECK : ''}</span>
          <span class="habit-name">${escapeHtml(h.name)}</span>
        </div>
        ${streak > 0 ? `<span class="habit-streak">${Jalali.toPersianDigits(streak)} روز</span>` : ''}
        <button type="button" class="habit-del" title="حذف عادت" aria-label="حذف عادت">${SVG_CLOSE}</button>
      `;

      const toggleHabit = () => {
        if (!h.completedDates) h.completedDates = {};
        if (h.completedDates[key]) delete h.completedDates[key];
        else h.completedDates[key] = true;
        saveData();
        renderHabits();
      };

      item.querySelector('.habit-left').addEventListener('click', toggleHabit);
      item.querySelector('.habit-left').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleHabit();
        }
      });

      item.querySelector('.habit-del').addEventListener('click', () => {
        const snapshot = structuredClone(h);
        state.data.habits = state.data.habits.filter((x) => x.id !== h.id);
        saveData();
        renderHabits();
        showToast(`عادت «${snapshot.name}» حذف شد`, () => {
          state.data.habits.splice(index, 0, snapshot);
          saveData();
          renderHabits();
        });
      });

      list.appendChild(item);
    });
  }

  // ---------- Render Header ----------
  function renderHeader() {
    const { jy, jm, jd } = state.selectedDate;
    const titleEl = document.getElementById('selectedDateTitle');
    const subEl = document.getElementById('selectedDateSub');

    const pillEl = document.getElementById('todayPill');
    const isSelToday = selectedKey() === todayKey();
    if (pillEl) {
      pillEl.textContent = isSelToday ? 'امروز' : 'روز انتخاب‌شده';
      pillEl.classList.toggle('other-day', !isSelToday);
    }

    const holidayEl = document.getElementById('holidayBadge');
    if (holidayEl) {
      const ev = Jalali.getJalaliEvent(jm, jd);
      if (ev) {
        holidayEl.classList.remove('is-hidden');
        holidayEl.textContent = ev.title;
        holidayEl.classList.toggle('occasion', !ev.holiday);
      } else {
        holidayEl.classList.add('is-hidden');
      }
    }

    if (state.view === 'daily') {
      titleEl.textContent = Jalali.formatJalaliFull(jy, jm, jd);
      subEl.textContent = Jalali.formatGregorianSub(jy, jm, jd);
    } else if (state.view === 'weekly') {
      const week = Jalali.getJalaliWeekRange(jy, jm, jd);
      const s = week[0];
      const e = week[6];
      titleEl.textContent = `هفته ${Jalali.toPersianDigits(s.jd)} ${Jalali.PERSIAN_MONTHS[s.jm - 1]} تا ${Jalali.toPersianDigits(e.jd)} ${Jalali.PERSIAN_MONTHS[e.jm - 1]} ${Jalali.toPersianDigits(e.jy)}`;
      subEl.textContent = `روز انتخاب‌شده: ${Jalali.formatJalaliFull(jy, jm, jd)}`;
    } else {
      titleEl.textContent = `${Jalali.PERSIAN_MONTHS[jm - 1]} ${Jalali.toPersianDigits(jy)}`;
      subEl.textContent = `روز انتخاب‌شده: ${Jalali.formatJalaliFull(jy, jm, jd)}`;
    }
  }

  function getOverdueTasks() {
    const todK = todayKey();
    return state.data.tasks.filter(
      (t) => !t.done && (!t.repeat || t.repeat === 'none') && t.dateKey < todK
    );
  }

  function moveOverdueToToday() {
    const todK = todayKey();
    let moved = 0;
    state.data.tasks.forEach((t) => {
      if (!t.done && (!t.repeat || t.repeat === 'none') && t.dateKey < todK) {
        t.dateKey = todK;
        moved++;
      }
    });
    if (moved > 0) {
      saveData();
      renderAll();
      showToast(`${Jalali.toPersianDigits(moved)} کار معوقه به امروز منتقل شد`);
    }
  }

  let smartBannerDismissed = false;

  // ---------- Render Daily View ----------
  function renderDailyView(container) {
    const key = selectedKey();
    const tasks = getFilteredTasksForDate(key);
    const focusVal = state.data.focuses[key] || '';
    const noteVal = state.data.notes[key] || '';

    const grid = document.createElement('div');
    grid.className = 'daily-grid';

    const unfinishedCount = tasks.filter((t) => !t._effectiveDone && (!t.repeat || t.repeat === 'none')).length;
    const isToday = key === todayKey();
    const overdueList = isToday ? getOverdueTasks() : [];
    const urgentToday = isToday ? tasks.filter((t) => !t._effectiveDone && t.priority === 'high') : [];

    let smartBannerHtml = '';
    if (isToday && !smartBannerDismissed && (overdueList.length > 0 || urgentToday.length > 0)) {
      const parts = [];
      if (overdueList.length > 0) parts.push(`${Jalali.toPersianDigits(overdueList.length)} کار معوقه از روزهای قبل`);
      if (urgentToday.length > 0) parts.push(`${Jalali.toPersianDigits(urgentToday.length)} کار فوری امروز`);
      smartBannerHtml = `
        <div class="smart-reminder-banner" id="smartReminderBanner">
          <div class="smart-reminder-text">
            <span>یادآوری هوشمند: ${parts.join(' و ')} دارید.</span>
          </div>
          <div class="smart-reminder-actions">
            ${overdueList.length > 0 ? '<button type="button" class="rollover-btn" id="moveOverdueBtn">انتقال به امروز</button>' : ''}
            ${urgentToday.length > 0 ? '<button type="button" class="btn-outline" id="filterUrgentBtn">فقط فوری‌ها</button>' : ''}
            <button type="button" class="task-action-btn" id="dismissSmartBannerBtn" aria-label="بستن یادآوری">${SVG_CLOSE}</button>
          </div>
        </div>
      `;
    }

    const tasksPanel = document.createElement('div');
    tasksPanel.className = 'panel';
    tasksPanel.innerHTML = `
      <div class="panel-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <h3>کارهای امروز</h3>
          <span class="panel-count">${Jalali.toPersianDigits(tasks.length)} مورد</span>
        </div>
        ${unfinishedCount > 0 ? `<button type="button" class="rollover-btn" id="rolloverBtn">انتقال باقی‌مانده به فردا</button>` : ''}
      </div>
      ${smartBannerHtml}
      <div class="top-focus-box">
        <div class="top-focus-label">مهم‌ترین هدف امروز</div>
        <input type="text" class="top-focus-input" id="dailyFocusInput" value="${escapeHtml(focusVal)}" placeholder="اگر امروز فقط یک کار مهم انجام دهم، آن چیست؟" aria-label="مهم‌ترین هدف امروز" />
      </div>
      <div class="task-list" id="dailyTaskList"></div>
      <div class="daily-note-wrap">
        <label for="dailyNoteArea">یادداشت روز</label>
        <textarea class="daily-note-area" id="dailyNoteArea" placeholder="نکات مهم امروز را اینجا بنویسید...">${escapeHtml(noteVal)}</textarea>
      </div>
    `;

    const taskListEl = tasksPanel.querySelector('#dailyTaskList');
    if (tasks.length === 0) {
      taskListEl.innerHTML = `
        <div class="empty-state">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M8 10h8M8 14h5"/></svg>
          <span>این روز فعلاً خالی است؛ با آرامش برنامه‌ریزی کنید.</span>
        </div>
      `;
    } else {
      tasks.forEach((task) => {
        const card = document.createElement('div');
        const tColor = getCategoryColor(task.category);
        const isDone = task._effectiveDone;
        const timeText = task.time
          ? task.endTime
            ? `از ${Jalali.toPersianDigits(task.time)} تا ${Jalali.toPersianDigits(task.endTime)}`
            : Jalali.toPersianDigits(task.time)
          : '';

        card.className = 'task-card' + (isDone ? ' done' : '') + (state.lastAddedTaskId === task.id ? ' is-entering' : '');
        card.style.borderRight = `3px solid ${tColor}`;

        const subtasksHtml =
          Array.isArray(task.subtasks) && task.subtasks.length > 0
            ? `<div class="task-subtasks">
                ${task.subtasks
                  .map(
                    (st) => `
                  <label class="task-subtask-row ${st.done ? 'done' : ''}">
                    <input type="checkbox" data-subid="${st.id}" ${st.done ? 'checked' : ''} />
                    <span>${escapeHtml(st.text)}</span>
                  </label>`
                  )
                  .join('')}
              </div>`
            : '';

        card.innerHTML = `
          <button type="button" class="task-checkbox" aria-label="انجام شد" style="border-color:${tColor};${isDone ? `background:${tColor};color:#fff;` : ''}">${isDone ? SVG_CHECK : ''}</button>
          <div class="task-body">
            <div class="task-title">${escapeHtml(task.title)}</div>
            ${task.note ? `<div class="task-note-preview">${escapeHtml(task.note)}</div>` : ''}
            ${subtasksHtml}
            <div class="task-badges">
              ${timeText ? `<span class="badge badge-time">${timeText}</span>` : ''}
              ${task.repeat && task.repeat !== 'none' ? `<span class="badge badge-time">${REPEAT_LABELS[task.repeat]}</span>` : ''}
              ${task.reminder && task.reminder !== 'none' ? `<span class="badge badge-time">یادآور</span>` : ''}
              ${task.pomodoroCount ? `<span class="badge badge-time">${Jalali.toPersianDigits(task.pomodoroCount)} پومودورو</span>` : ''}
              <span class="badge badge-cat-${task.category}">${getCategoryLabel(task.category)}</span>
              <span class="badge badge-prio-${task.priority}">${PRIORITY_LABELS[task.priority] || 'عادی'}</span>
            </div>
          </div>
          <div class="task-actions">
            <button type="button" class="task-action-btn edit" title="ویرایش" aria-label="ویرایش کار">${SVG_EDIT}</button>
            <button type="button" class="task-action-btn delete" title="حذف" aria-label="حذف کار">${SVG_TRASH}</button>
          </div>
        `;

        card.querySelector('.task-checkbox').addEventListener('click', () => toggleTask(task.id, key));
        card.querySelector('.edit').addEventListener('click', () => openEditModal(task.id));
        card.querySelector('.delete').addEventListener('click', () => deleteTask(task.id));
        card.querySelectorAll('.task-subtask-row input').forEach((chk) => {
          chk.addEventListener('change', () => toggleSubtask(task.id, chk.dataset.subid));
        });
        taskListEl.appendChild(card);
      });
      state.lastAddedTaskId = null;
    }

    const rolloverBtn = tasksPanel.querySelector('#rolloverBtn');
    if (rolloverBtn) rolloverBtn.addEventListener('click', () => rolloverUnfinishedTasks(key));

    const moveOverdueBtn = tasksPanel.querySelector('#moveOverdueBtn');
    if (moveOverdueBtn) moveOverdueBtn.addEventListener('click', moveOverdueToToday);

    const filterUrgentBtn = tasksPanel.querySelector('#filterUrgentBtn');
    if (filterUrgentBtn) {
      filterUrgentBtn.addEventListener('click', () => {
        state.priorityFilter = 'high';
        state.statusFilter = 'pending';
        document.getElementById('priorityFilterSelect').value = 'high';
        document.getElementById('statusFilterSelect').value = 'pending';
        renderAll();
      });
    }

    const dismissBannerBtn = tasksPanel.querySelector('#dismissSmartBannerBtn');
    if (dismissBannerBtn) {
      dismissBannerBtn.addEventListener('click', () => {
        smartBannerDismissed = true;
        renderAll();
      });
    }

    tasksPanel.querySelector('#dailyFocusInput').addEventListener('input', (e) => {
      state.data.focuses[key] = e.target.value;
      saveData();
    });

    tasksPanel.querySelector('#dailyNoteArea').addEventListener('input', (e) => {
      state.data.notes[key] = e.target.value;
      saveData();
    });

    // Timeline Panel
    const timelinePanel = document.createElement('div');
    timelinePanel.className = 'panel timeline-panel';
    timelinePanel.innerHTML = `
      <div class="panel-header">
        <h3>جدول زمانی</h3>
        <span class="panel-count">۰۶:۰۰ تا ۲۳:۰۰</span>
      </div>
      <div class="timeline-list" id="timelineList"></div>
    `;

    const timelineList = timelinePanel.querySelector('#timelineList');
    const timedTasks = tasks.filter((t) => Boolean(t.time));
    const now = new Date();
    const nowHour = now.getHours();
    const nowMin = now.getMinutes();

    for (let h = 6; h <= 23; h++) {
      const slot = document.createElement('div');
      slot.className = 'timeline-slot';
      const hourStr = String(h).padStart(2, '0') + ':00';
      const slotTasks = timedTasks.filter((t) => Number(t.time.split(':')[0]) === h);

      let blocksHtml = slotTasks
        .map((t) => {
          const c = getCategoryColor(t.category);
          const timeLbl = t.endTime
            ? `${Jalali.toPersianDigits(t.time)} تا ${Jalali.toPersianDigits(t.endTime)}`
            : Jalali.toPersianDigits(t.time);
          return `
          <div class="timeline-block ${t._effectiveDone ? 'done' : ''}" data-id="${t.id}" style="background:var(--bg-surface-2);border-right-color:${c};">
            <span>${escapeHtml(t.title)}</span>
            <span style="color:var(--text-muted);">${timeLbl}</span>
          </div>`;
        })
        .join('');

      let nowLineHtml = '';
      if (isToday && nowHour === h) {
        const topPct = Math.round((nowMin / 60) * 100);
        nowLineHtml = `<div class="now-line" style="top:${topPct}%;"></div>`;
      }

      slot.innerHTML = `
        <div class="timeline-hour">${Jalali.toPersianDigits(hourStr)}</div>
        <div class="timeline-content">${blocksHtml}</div>
        ${nowLineHtml}
      `;

      slot.querySelectorAll('.timeline-block').forEach((el) => {
        el.addEventListener('click', () => toggleTask(el.dataset.id, key));
      });

      timelineList.appendChild(slot);
    }

    grid.appendChild(tasksPanel);
    grid.appendChild(timelinePanel);
    container.appendChild(grid);
  }

  // ---------- Render Weekly View ----------
  function renderWeeklyView(container) {
    const { jy, jm, jd } = state.selectedDate;
    const weekDays = Jalali.getJalaliWeekRange(jy, jm, jd);
    const todK = todayKey();
    const selK = selectedKey();

    const grid = document.createElement('div');
    grid.className = 'week-grid';

    weekDays.forEach((d, idx) => {
      const k = Jalali.toDateKey(d.jy, d.jm, d.jd);
      const tasks = getFilteredTasksForDate(k);

      const col = document.createElement('div');
      col.className = 'week-col';
      if (idx === 6) col.classList.add('friday');
      if (k === todK) col.classList.add('today');
      if (k === selK) col.classList.add('selected');

      col.innerHTML = `
        <div class="week-col-header">
          <span class="week-col-day">${Jalali.PERSIAN_WEEKDAYS[idx]}</span>
          <span class="week-col-date">${Jalali.toPersianDigits(d.jd)} ${Jalali.PERSIAN_MONTHS[d.jm - 1]}</span>
        </div>
        <div class="week-col-tasks" style="display:flex;flex-direction:column;gap:6px;"></div>
        <form class="week-inline-add">
          <input type="text" placeholder="افزودن کار..." aria-label="افزودن کار برای ${Jalali.PERSIAN_WEEKDAYS[idx]}" />
        </form>
      `;

      col.querySelector('.week-col-header').addEventListener('click', () => {
        state.selectedDate = { ...d };
        state.miniCalMonth = { jy: d.jy, jm: d.jm };
        switchView('daily');
      });

      const listEl = col.querySelector('.week-col-tasks');
      tasks.forEach((t) => {
        const c = getCategoryColor(t.category);
        const isDone = t._effectiveDone;
        const item = document.createElement('div');
        item.className = 'week-task-item' + (isDone ? ' done' : '');
        item.style.borderRight = `3px solid ${c}`;
        item.innerHTML = `
          <span>${isDone ? SVG_CHECK : ''}</span>
          <span style="flex:1;word-break:break-word;">${t.time ? `<small style="color:var(--text-muted);">${Jalali.toPersianDigits(t.time)} </small>` : ''}${escapeHtml(t.title)}</span>
        `;
        item.addEventListener('click', () => toggleTask(t.id, k));
        listEl.appendChild(item);
      });

      col.querySelector('.week-inline-add').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = e.target.querySelector('input');
        const title = input.value.trim();
        if (!title) return;
        addTask({ title, dateKey: k });
        input.value = '';
      });

      grid.appendChild(col);
    });

    container.appendChild(grid);
  }

  // ---------- Render Monthly View ----------
  function renderMonthlyView(container) {
    const { jy, jm } = state.selectedDate;
    const firstWd = Jalali.getPersianWeekday(jy, jm, 1);
    const totalDays = Jalali.jalaaliMonthLength(jy, jm);
    const todK = todayKey();
    const selK = selectedKey();

    const panel = document.createElement('div');
    panel.className = 'month-panel';
    panel.innerHTML = `
      <div class="month-weekdays">
        <span>شنبه</span><span>یک‌شنبه</span><span>دوشنبه</span><span>سه‌شنبه</span><span>چهارشنبه</span><span>پنج‌شنبه</span><span class="friday">جمعه</span>
      </div>
      <div class="month-grid"></div>
    `;

    const grid = panel.querySelector('.month-grid');

    for (let i = 0; i < firstWd; i++) {
      const empty = document.createElement('div');
      empty.className = 'month-cell empty';
      grid.appendChild(empty);
    }

    for (let d = 1; d <= totalDays; d++) {
      const k = Jalali.toDateKey(jy, jm, d);
      const wd = Jalali.getPersianWeekday(jy, jm, d);
      const ev = Jalali.getJalaliEvent(jm, d);
      const tasks = getFilteredTasksForDate(k);

      const cell = document.createElement('div');
      cell.className = 'month-cell';
      if (wd === 6 || (ev && ev.holiday)) cell.classList.add('friday');
      if (k === todK) cell.classList.add('today');
      if (k === selK) cell.classList.add('selected');

      const pills = tasks
        .slice(0, 3)
        .map((t) => `<div class="month-pill ${t._effectiveDone ? 'done' : ''}" style="border-right:3px solid ${getCategoryColor(t.category)};background:var(--bg-surface-2);">${escapeHtml(t.title)}</div>`)
        .join('');
      const more =
        tasks.length > 3
          ? `<div class="month-more">${Jalali.toPersianDigits(tasks.length - 3)} کار دیگر</div>`
          : '';

      cell.innerHTML = `
        <div class="month-cell-num">
          <span>${Jalali.toPersianDigits(d)}</span>
          ${ev ? `<span style="color:${ev.holiday ? 'var(--danger)' : 'var(--warning)'};max-width:75%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ev.title)}</span>` : tasks.length > 0 ? `<span style="color:var(--text-muted);">${Jalali.toPersianDigits(tasks.length)}</span>` : ''}
        </div>
        ${pills}
        ${more}
      `;

      cell.addEventListener('click', () => {
        state.selectedDate = { jy, jm, jd: d };
        switchView('daily');
      });

      grid.appendChild(cell);
    }

    container.appendChild(panel);
  }

  // ---------- Task Actions ----------
  function addTask({
    title,
    time = '',
    endTime = '',
    category = 'work',
    priority = 'medium',
    repeat = 'none',
    reminder = 'none',
    note = '',
    dateKey,
  }) {
    const newTask = {
      id: uid(),
      title: title.trim(),
      time,
      endTime,
      category,
      priority,
      repeat,
      reminder,
      note,
      subtasks: [],
      done: false,
      completedDates: {},
      pomodoroCount: 0,
      dateKey: dateKey || selectedKey(),
      createdAt: Date.now(),
    };
    state.data.tasks.push(newTask);
    state.lastAddedTaskId = newTask.id;
    saveData();
    renderAll();
  }

  function toggleTask(id, dateKey = selectedKey()) {
    const task = state.data.tasks.find((t) => t.id === id);
    if (!task) return;
    if (task.repeat && task.repeat !== 'none') {
      if (!task.completedDates) task.completedDates = {};
      if (task.completedDates[dateKey]) delete task.completedDates[dateKey];
      else task.completedDates[dateKey] = true;
    } else {
      task.done = !task.done;
    }
    saveData();
    renderAll();
  }

  function toggleSubtask(taskId, subId) {
    const task = state.data.tasks.find((t) => t.id === taskId);
    if (!task || !Array.isArray(task.subtasks)) return;
    const sub = task.subtasks.find((s) => s.id === subId);
    if (!sub) return;
    sub.done = !sub.done;
    saveData();
    renderAll();
  }

  function deleteTask(id) {
    const idx = state.data.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const snapshot = structuredClone(state.data.tasks[idx]);
    state.data.tasks.splice(idx, 1);
    if (!state.data.deletedIds) state.data.deletedIds = {};
    state.data.deletedIds[id] = Date.now();
    saveData();
    renderAll();
    showToast(`کار «${snapshot.title}» حذف شد`, () => {
      delete state.data.deletedIds[id];
      state.data.tasks.splice(idx, 0, snapshot);
      saveData();
      renderAll();
    });
  }

  function rolloverUnfinishedTasks(fromKey) {
    const parsed = Jalali.parseDateKey(fromKey);
    const nextDay = Jalali.addDaysJalaali(parsed.jy, parsed.jm, parsed.jd, 1);
    const nextKey = Jalali.toDateKey(nextDay.jy, nextDay.jm, nextDay.jd);
    let moved = 0;
    state.data.tasks.forEach((t) => {
      if (t.dateKey === fromKey && !t.done && (!t.repeat || t.repeat === 'none')) {
        t.dateKey = nextKey;
        moved++;
      }
    });
    if (moved > 0) {
      saveData();
      renderAll();
      showToast(`${Jalali.toPersianDigits(moved)} کار باقی‌مانده به فردا منتقل شد`);
    }
  }

  // ---------- Edit Modal & Jalali Date Picker ----------
  function populateEditDateSelectors(jy, jm, jd) {
    const ySel = document.getElementById('editTaskYear');
    const mSel = document.getElementById('editTaskMonth');
    const dSel = document.getElementById('editTaskDay');

    ySel.innerHTML = '';
    for (let y = today.jy - 2; y <= today.jy + 5; y++) {
      ySel.innerHTML += `<option value="${y}" ${y === jy ? 'selected' : ''}>${Jalali.toPersianDigits(y)}</option>`;
    }

    mSel.innerHTML = Jalali.PERSIAN_MONTHS.map(
      (name, i) => `<option value="${i + 1}" ${i + 1 === jm ? 'selected' : ''}>${name}</option>`
    ).join('');

    function fillDays(year, month, activeDay) {
      const len = Jalali.jalaaliMonthLength(year, month);
      const safeDay = Math.min(activeDay, len);
      dSel.innerHTML = '';
      for (let d = 1; d <= len; d++) {
        dSel.innerHTML += `<option value="${d}" ${d === safeDay ? 'selected' : ''}>${Jalali.toPersianDigits(d)}</option>`;
      }
    }

    fillDays(jy, jm, jd);
    ySel.onchange = () => fillDays(Number(ySel.value), Number(mSel.value), Number(dSel.value));
    mSel.onchange = () => fillDays(Number(ySel.value), Number(mSel.value), Number(dSel.value));
  }

  function renderEditSubtasks() {
    const listEl = document.getElementById('editSubtaskList');
    if (!listEl) return;
    listEl.innerHTML = '';
    editSubtasksDraft.forEach((st) => {
      const row = document.createElement('div');
      row.className = 'edit-subtask-item' + (st.done ? ' done' : '');
      row.innerHTML = `
        <label>
          <input type="checkbox" ${st.done ? 'checked' : ''} />
          <span>${escapeHtml(st.text)}</span>
        </label>
        <button type="button" class="habit-del" title="حذف زیرکار" aria-label="حذف زیرکار">${SVG_CLOSE}</button>
      `;
      row.querySelector('input').addEventListener('change', (e) => {
        st.done = e.target.checked;
        renderEditSubtasks();
      });
      row.querySelector('.habit-del').addEventListener('click', () => {
        editSubtasksDraft = editSubtasksDraft.filter((x) => x.id !== st.id);
        renderEditSubtasks();
      });
      listEl.appendChild(row);
    });
  }

  function openEditModal(id) {
    const task = state.data.tasks.find((t) => t.id === id);
    if (!task) return;
    const parsed = Jalali.parseDateKey(task.dateKey);
    populateEditDateSelectors(parsed.jy, parsed.jm, parsed.jd);

    document.getElementById('editTaskId').value = task.id;
    document.getElementById('editTaskTitle').value = task.title;
    document.getElementById('editTaskTime').value = task.time || '';
    document.getElementById('editTaskEndTime').value = task.endTime || '';
    document.getElementById('editTaskCategory').value = task.category || 'work';
    document.getElementById('editTaskPriority').value = task.priority || 'medium';
    document.getElementById('editTaskRepeat').value = task.repeat || 'none';
    document.getElementById('editTaskReminder').value = task.reminder || 'none';
    document.getElementById('editTaskNote').value = task.note || '';

    editSubtasksDraft = Array.isArray(task.subtasks) ? structuredClone(task.subtasks) : [];
    renderEditSubtasks();
    document.getElementById('editModalBackdrop').classList.add('open');
  }

  function closeEditModal() {
    document.getElementById('editModalBackdrop').classList.remove('open');
  }

  function switchView(viewName) {
    state.view = viewName;
    document.querySelectorAll('.view-tab').forEach((btn) => {
      const isActive = btn.dataset.view === viewName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mobileView === viewName);
    });
    renderAll();
  }

  function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.add('open');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
  }

  function mergePlannerData(current, incoming) {
    const mergedDeleted = { ...(current.deletedIds || {}), ...(incoming.deletedIds || {}) };
    const taskMap = new Map();
    (current.tasks || []).forEach((t) => {
      if (!mergedDeleted[t.id]) taskMap.set(t.id, t);
    });
    (incoming.tasks || []).forEach((t) => {
      if (!mergedDeleted[t.id] && !taskMap.has(t.id)) taskMap.set(t.id, t);
    });

    const habitMap = new Map(current.habits.map((h) => [h.id, h]));
    (incoming.habits || []).forEach((h) => {
      if (!habitMap.has(h.id)) {
        habitMap.set(h.id, h);
      } else {
        const existing = habitMap.get(h.id);
        existing.completedDates = { ...(existing.completedDates || {}), ...(h.completedDates || {}) };
      }
    });

    return sanitizePlannerData({
      theme: current.theme,
      minimalMode: current.minimalMode,
      sidebarCollapsed: current.sidebarCollapsed,
      pomodoroMinutes: current.pomodoroMinutes || incoming.pomodoroMinutes || 25,
      lastBackupAt: current.lastBackupAt,
      notificationSound: current.notificationSound,
      tasks: Array.from(taskMap.values()),
      deletedIds: mergedDeleted,
      notes: { ...(incoming.notes || {}), ...(current.notes || {}) },
      focuses: { ...(incoming.focuses || {}), ...(current.focuses || {}) },
      habits: Array.from(habitMap.values()),
    });
  }

  function updateFilterIndicator() {
    const btn = document.getElementById('filterToggleBtn');
    if (!btn) return;
    const active =
      state.categoryFilter !== 'all' ||
      state.statusFilter !== 'all' ||
      state.priorityFilter !== 'all';
    btn.classList.toggle('has-active', active);
  }

  function renderAll() {
    renderHeader();
    renderMiniCalendar();
    renderProgress();
    renderPomodoroTaskSelect();
    renderHabits();
    updateFilterIndicator();
    checkBackupReminder();

    const container = document.getElementById('viewContainer');
    container.innerHTML = '';
    if (state.view === 'daily') renderDailyView(container);
    else if (state.view === 'weekly') renderWeeklyView(container);
    else renderMonthlyView(container);
  }

  // ---------- Event Listeners ----------
  function init() {
    populateCategoriesUI();
    applyLayoutPrefs();
    loadCustomAudioFromDb();

    // Desktop Sidebar Collapse & Minimal Mode
    document.getElementById('sidebarToggleBtn').addEventListener('click', () => {
      state.data.sidebarCollapsed = !state.data.sidebarCollapsed;
      applyLayoutPrefs();
      saveData();
    });

    document.getElementById('minimalModeBtn').addEventListener('click', () => {
      state.data.minimalMode = !state.data.minimalMode;
      if (state.data.minimalMode && state.view !== 'daily') {
        state.view = 'daily';
      }
      applyLayoutPrefs();
      saveData();
      renderAll();
    });

    // Mini Calendar Nav
    document.getElementById('miniPrevMonth').addEventListener('click', () => {
      let { jy, jm } = state.miniCalMonth;
      jm -= 1;
      if (jm < 1) { jm = 12; jy -= 1; }
      state.miniCalMonth = { jy, jm };
      renderMiniCalendar();
    });

    document.getElementById('miniNextMonth').addEventListener('click', () => {
      let { jy, jm } = state.miniCalMonth;
      jm += 1;
      if (jm > 12) { jm = 1; jy += 1; }
      state.miniCalMonth = { jy, jm };
      renderMiniCalendar();
    });

    // Top Period Nav (1 day at a time)
    document.getElementById('todayBtn').addEventListener('click', () => {
      state.selectedDate = { ...today };
      state.miniCalMonth = { jy: today.jy, jm: today.jm };
      renderAll();
    });

    document.getElementById('prevPeriodBtn').addEventListener('click', () => {
      const { jy, jm, jd } = state.selectedDate;
      state.selectedDate = Jalali.addDaysJalaali(jy, jm, jd, -1);
      state.miniCalMonth = { jy: state.selectedDate.jy, jm: state.selectedDate.jm };
      renderAll();
    });

    document.getElementById('nextPeriodBtn').addEventListener('click', () => {
      const { jy, jm, jd } = state.selectedDate;
      state.selectedDate = Jalali.addDaysJalaali(jy, jm, jd, 1);
      state.miniCalMonth = { jy: state.selectedDate.jy, jm: state.selectedDate.jm };
      renderAll();
    });

    // View Tabs & Mobile Bottom Nav
    document.querySelectorAll('.view-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.mobileView));
    });
    document.getElementById('mobileNavMenuBtn').addEventListener('click', openMobileSidebar);

    // Expandable Search
    const searchWrap = document.getElementById('searchWrap');
    const searchInput = document.getElementById('searchInput');
    document.getElementById('searchToggleBtn').addEventListener('click', () => {
      const isOpen = searchWrap.classList.toggle('open');
      document.getElementById('searchToggleBtn').setAttribute('aria-expanded', String(isOpen));
      if (isOpen) searchInput.focus();
      else if (state.searchQuery) {
        searchInput.value = '';
        state.searchQuery = '';
        renderAll();
      }
    });
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderAll();
    });

    // Unified Filter Popover
    const filterPopover = document.getElementById('filterPopover');
    const filterToggleBtn = document.getElementById('filterToggleBtn');
    filterToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = filterPopover.classList.toggle('open');
      filterToggleBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!filterPopover.contains(e.target) && e.target !== filterToggleBtn) {
        filterPopover.classList.remove('open');
        filterToggleBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('categoryFilterSelect').addEventListener('change', (e) => {
      state.categoryFilter = e.target.value;
      renderAll();
    });
    document.getElementById('statusFilterSelect').addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      renderAll();
    });
    document.getElementById('priorityFilterSelect').addEventListener('change', (e) => {
      state.priorityFilter = e.target.value;
      renderAll();
    });
    document.getElementById('resetFiltersBtn').addEventListener('click', () => {
      state.categoryFilter = 'all';
      state.statusFilter = 'all';
      state.priorityFilter = 'all';
      document.getElementById('categoryFilterSelect').value = 'all';
      document.getElementById('statusFilterSelect').value = 'all';
      document.getElementById('priorityFilterSelect').value = 'all';
      renderAll();
    });

    // Quick Add Form
    const quickMeta = document.getElementById('quickAddMeta');
    const toggleOptsBtn = document.getElementById('toggleQuickOptionsBtn');
    toggleOptsBtn.addEventListener('click', () => {
      const collapsed = quickMeta.classList.toggle('collapsed');
      toggleOptsBtn.setAttribute('aria-expanded', String(!collapsed));
    });

    document.getElementById('quickAddForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const titleEl = document.getElementById('quickTaskTitle');
      const title = titleEl.value.trim();
      if (!title) return;
      addTask({
        title,
        time: document.getElementById('quickTaskTime').value,
        endTime: document.getElementById('quickTaskEndTime').value,
        category: document.getElementById('quickTaskCategory').value,
        priority: document.getElementById('quickTaskPriority').value,
        repeat: document.getElementById('quickTaskRepeat').value,
        reminder: document.getElementById('quickTaskReminder').value,
      });
      titleEl.value = '';
      document.getElementById('quickTaskTime').value = '';
      document.getElementById('quickTaskEndTime').value = '';
      document.getElementById('quickTaskRepeat').value = 'none';
      document.getElementById('quickTaskReminder').value = 'none';
    });

    // Edit Modal & Subtasks
    document.getElementById('closeEditModal').addEventListener('click', closeEditModal);
    document.getElementById('cancelEditModal').addEventListener('click', closeEditModal);
    document.getElementById('addSubtaskBtn').addEventListener('click', () => {
      const inp = document.getElementById('editSubtaskInput');
      const text = inp.value.trim();
      if (!text) return;
      editSubtasksDraft.push({ id: uid(), text, done: false });
      inp.value = '';
      renderEditSubtasks();
    });
    document.getElementById('editSubtaskInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('addSubtaskBtn').click();
      }
    });
    document.getElementById('deleteTaskModalBtn').addEventListener('click', () => {
      const id = document.getElementById('editTaskId').value;
      closeEditModal();
      deleteTask(id);
    });
    document.getElementById('editTaskForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('editTaskId').value;
      const task = state.data.tasks.find((t) => t.id === id);
      if (task) {
        task.title = document.getElementById('editTaskTitle').value.trim();
        task.dateKey = Jalali.toDateKey(
          Number(document.getElementById('editTaskYear').value),
          Number(document.getElementById('editTaskMonth').value),
          Number(document.getElementById('editTaskDay').value)
        );
        task.time = document.getElementById('editTaskTime').value;
        task.endTime = document.getElementById('editTaskEndTime').value;
        task.category = document.getElementById('editTaskCategory').value;
        task.priority = document.getElementById('editTaskPriority').value;
        task.repeat = document.getElementById('editTaskRepeat').value;
        task.reminder = document.getElementById('editTaskReminder').value;
        task.subtasks = structuredClone(editSubtasksDraft);
        task.note = document.getElementById('editTaskNote').value;
        saveData();
        renderAll();
      }
      closeEditModal();
    });

    // Habit Modal
    const habitBackdrop = document.getElementById('habitModalBackdrop');
    document.getElementById('addHabitBtn').addEventListener('click', () => {
      habitBackdrop.classList.add('open');
      document.getElementById('habitNameInput').focus();
    });
    document.getElementById('closeHabitModal').addEventListener('click', () => habitBackdrop.classList.remove('open'));
    document.getElementById('cancelHabitModal').addEventListener('click', () => habitBackdrop.classList.remove('open'));
    document.getElementById('addHabitForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('habitNameInput');
      const name = input.value.trim();
      if (!name) return;
      state.data.habits.push({ id: uid(), name, completedDates: {} });
      input.value = '';
      saveData();
      renderHabits();
      habitBackdrop.classList.remove('open');
    });

    // Mobile Sidebar
    document.getElementById('mobileSidebarBtn').addEventListener('click', openMobileSidebar);
    document.getElementById('closeSidebarBtn').addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    // Unified Settings Modal (Theme, Notifications, Sound, Sync, Backup)
    const settingsBackdrop = document.getElementById('settingsModalBackdrop');
    const serverSyncBox = document.getElementById('serverSyncBox');
    const soundPresetSel = document.getElementById('soundPresetSelect');
    const customSoundGroup = document.getElementById('customSoundGroup');
    const customSoundFile = document.getElementById('customSoundFile');
    const customSoundName = document.getElementById('customSoundName');

    async function openSettingsModal() {
      const cfg = state.data.notificationSound || { preset: 'chime', customName: '' };
      soundPresetSel.value = cfg.preset || 'chime';
      customSoundGroup.classList.toggle('is-hidden', soundPresetSel.value !== 'custom');
      customSoundName.textContent = cfg.customName ? `فایل فعلی: ${cfg.customName}` : '';

      if (serverSyncEnabled) {
        try {
          const r = await syncFetch('/api/info');
          const info = await r.json();
          const localLink = info.localHostnameUrl
            ? `<div style="direction:ltr;text-align:left;font-weight:700;color:var(--accent);margin-top:4px;">${info.localHostnameUrl}</div>`
            : '';
          const links = (info.lanUrls || [])
            .map((u) => `<div style="direction:ltr;text-align:left;font-weight:600;color:var(--text-secondary);margin-top:2px;">${u}</div>`)
            .join('');
          serverSyncBox.innerHTML = `<strong>همگام‌سازی زنده فعال است.</strong> آدرس دائمی گوشی (برای هر وای‌فای):${localLink}<div style="margin-top:6px;">آدرس IP فعلی:</div>${links}`;
        } catch {
          serverSyncBox.textContent = 'همگام‌سازی با سرور فعال است.';
        }
      } else {
        serverSyncBox.innerHTML = 'حالت آفلاین مرورگر: برای همگام‌سازی زنده روی وای‌فای، فایل <code>start-sync-server.bat</code> را اجرا کنید یا از همگام‌سازی ابری زیر استفاده کنید.';
      }
      const cCfg = getCloudConfig();
      document.getElementById('cloudBinId').value = cCfg.binId;
      document.getElementById('cloudApiKey').value = cCfg.apiKey;
      document.getElementById('cloudPassphrase').value = cCfg.passphrase;
      settingsBackdrop.classList.add('open');
    }

    document.getElementById('openSettingsBtn').addEventListener('click', openSettingsModal);
    document.getElementById('mobileNavSettingsBtn').addEventListener('click', openSettingsModal);
    document.getElementById('closeSettingsModal').addEventListener('click', () => {
      settingsBackdrop.classList.remove('open');
    });

    document.getElementById('saveCloudSyncBtn').addEventListener('click', async () => {
      const binId = document.getElementById('cloudBinId').value.trim();
      const apiKey = document.getElementById('cloudApiKey').value.trim();
      const passphrase = document.getElementById('cloudPassphrase').value;
      localStorage.setItem(CLOUD_SYNC_KEY, JSON.stringify({ binId, apiKey, passphrase }));
      if (binId && apiKey) {
        await syncWithCloudNow(true);
      } else {
        showToast('تنظیمات ابری پاک شد');
      }
    });

    document.getElementById('syncNowBtn').addEventListener('click', async () => {
      if (hasCloudConfig()) await syncWithCloudNow(true);
      else if (serverSyncEnabled) await syncWithServerNow(true);
      else showToast('ابتدا شناسه و کلید ابری را وارد و ذخیره کنید');
    });

    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      state.data.theme = state.data.theme === 'dark' ? 'light' : 'dark';
      applyLayoutPrefs();
      saveData();
    });

    soundPresetSel.addEventListener('change', () => {
      customSoundGroup.classList.toggle('is-hidden', soundPresetSel.value !== 'custom');
    });

    customSoundFile.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        await saveCustomAudioToDb(reader.result);
        if (!state.data.notificationSound) state.data.notificationSound = {};
        state.data.notificationSound.customName = file.name;
        customSoundName.textContent = `فایل انتخاب‌شده: ${file.name}`;
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('testSoundBtn').addEventListener('click', () => {
      playGentleChime(soundPresetSel.value);
    });

    document.getElementById('saveSoundBtn').addEventListener('click', () => {
      if (!state.data.notificationSound) state.data.notificationSound = {};
      state.data.notificationSound.preset = soundPresetSel.value;
      saveData();
      showToast('صدای اعلان ذخیره شد');
    });

    document.getElementById('copySyncCodeBtn').addEventListener('click', async () => {
      const jsonStr = JSON.stringify(state.data);
      const encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      const area = document.getElementById('syncCodeArea');
      area.value = encoded;
      area.select();
      try {
        await navigator.clipboard.writeText(encoded);
        showToast('کد همگام‌سازی کپی شد');
      } catch {
        showToast('کد در کادر قرار گرفت؛ آن را کپی کنید');
      }
    });

    document.getElementById('applySyncCodeBtn').addEventListener('click', () => {
      const raw = document.getElementById('syncCodeArea').value.trim();
      if (!raw) return;
      try {
        const decoded = decodeURIComponent(escape(atob(raw)));
        const parsed = JSON.parse(decoded);
        const sanitized = sanitizePlannerData(parsed);
        const mode = document.querySelector('input[name="syncMode"]:checked')?.value || 'merge';
        if (mode === 'overwrite') {
          if (!confirm('آیا مطمئن هستید؟ قبل از جایگزینی، یک فایل پشتیبان خودکار دانلود می‌شود.')) return;
          downloadBackupFile('rooznegar-auto-backup');
          state.data = sanitized;
        } else {
          state.data = mergePlannerData(state.data, sanitized);
        }
        applyLayoutPrefs();
        saveData();
        renderAll();
        settingsBackdrop.classList.remove('open');
        showToast(mode === 'merge' ? 'داده‌ها با موفقیت ادغام شدند' : 'داده‌ها جایگزین شدند');
      } catch {
        alert('کد وارد شده معتبر نیست.');
      }
    });

    document.getElementById('exportBtn').addEventListener('click', () => downloadBackupFile());
    document.getElementById('quickBackupBtn').addEventListener('click', () => downloadBackupFile());

    const importInput = document.getElementById('importFileInput');
    document.getElementById('importBtn').addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || !Array.isArray(parsed.tasks)) throw new Error('Invalid');
          if (!confirm('قبل از بازیابی فایل، یک نسخه پشتیبان خودکار از داده‌های فعلی دانلود می‌شود. ادامه می‌دهید؟')) return;
          downloadBackupFile('rooznegar-auto-backup');
          state.data = sanitizePlannerData(parsed);
          applyLayoutPrefs();
          saveData();
          renderAll();
          settingsBackdrop.classList.remove('open');
          showToast('اطلاعات با موفقیت بازیابی شد');
        } catch {
          alert('فایل پشتیبان معتبر نیست.');
        }
      };
      reader.readAsText(file);
      importInput.value = '';
    });

    // Global Keyboard Shortcuts (works on both Persian & English keyboard via e.code)
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        closeEditModal();
        habitBackdrop.classList.remove('open');
        settingsBackdrop.classList.remove('open');
        filterPopover.classList.remove('open');
        closeMobileSidebar();
        return;
      }
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.code === 'KeyN') {
        e.preventDefault();
        document.getElementById('quickTaskTitle').focus();
      } else if (e.code === 'Slash') {
        e.preventDefault();
        if (!searchWrap.classList.contains('open')) searchWrap.classList.add('open');
        searchInput.focus();
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        document.getElementById('todayBtn').click();
      }
    });

    renderAll();
    initServerSync();
    initPomodoro();
    initNotifications();
    registerPWA();
  }

  // ---------- Notification Sound Engine ----------
  function playGentleChime(overridePreset) {
    try {
      const cfg = state.data.notificationSound || { preset: 'chime' };
      const preset = overridePreset || cfg.preset || 'chime';
      if (preset === 'silent') return;

      if (preset === 'custom' && cachedCustomAudioUrl) {
        const audio = new Audio(cachedCustomAudioUrl);
        audio.volume = 0.85;
        audio.play().catch(() => {});
        return;
      }

      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;

      const playTone = (freq, startOffset, dur, type = 'sine', peak = 0.16) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      if (preset === 'bell') {
        playTone(880, 0, 0.35, 'sine', 0.15);
        playTone(1318.5, 0.14, 0.5, 'sine', 0.14);
      } else if (preset === 'digital') {
        playTone(980, 0, 0.12, 'triangle', 0.15);
        playTone(980, 0.18, 0.12, 'triangle', 0.15);
      } else if (preset === 'zen') {
        playTone(396, 0, 0.9, 'sine', 0.18);
        playTone(528, 0.15, 0.85, 'sine', 0.1);
      } else {
        playTone(587.33, 0, 0.2, 'sine', 0.15);
        playTone(880, 0.15, 0.45, 'sine', 0.14);
      }
    } catch {
      // Ignore audio errors
    }
  }

  // ---------- Pomodoro Timer (Background-Accurate Date.now() + Task Link) ----------
  function initPomodoro() {
    let durationMin = Number(state.data.pomodoroMinutes) || 25;
    let remainingSec = durationMin * 60;
    let endTimeMs = null;
    let timerId = null;

    const displayEl = document.getElementById('pomoTimeDisplay');
    const toggleBtn = document.getElementById('pomoToggleBtn');
    const resetBtn = document.getElementById('pomoResetBtn');
    const modeBtns = document.querySelectorAll('.pomo-mode-btn');
    const customInput = document.getElementById('pomoCustomInput');
    const applyBtn = document.getElementById('pomoApplyBtn');
    const taskSelect = document.getElementById('pomoTaskSelect');

    toggleBtn.innerHTML = SVG_PLAY;

    function syncPresetHighlight(mins) {
      modeBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.pomo) === mins));
      if (customInput) customInput.value = mins;
    }

    function setDuration(mins, persist = true) {
      const clamped = Math.max(1, Math.min(180, Math.round(Number(mins) || 25)));
      stopTimer();
      durationMin = clamped;
      remainingSec = clamped * 60;
      syncPresetHighlight(clamped);
      updateDisplay();
      if (persist) {
        state.data.pomodoroMinutes = clamped;
        saveData();
      }
    }

    function updateDisplay() {
      const sec = Math.max(0, remainingSec);
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      displayEl.textContent = Jalali.toPersianDigits(`${m}:${s}`);
    }

    function stopTimer() {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      endTimeMs = null;
      toggleBtn.innerHTML = SVG_PLAY;
    }

    function tick() {
      if (!endTimeMs) return;
      remainingSec = Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000));
      updateDisplay();
      if (remainingSec <= 0) {
        stopTimer();
        playGentleChime();
        const linkedId = taskSelect ? taskSelect.value : '';
        if (linkedId) {
          const t = state.data.tasks.find((x) => x.id === linkedId);
          if (t) {
            t.pomodoroCount = (t.pomodoroCount || 0) + 1;
            saveData();
            renderAll();
          }
        }
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('روزنگار - پایان تایمر', {
            body: `زمان ${Jalali.toPersianDigits(durationMin)} دقیقه‌ای شما به پایان رسید.`,
          });
        }
        remainingSec = durationMin * 60;
        updateDisplay();
      }
    }

    toggleBtn.addEventListener('click', () => {
      if (timerId) {
        tick();
        stopTimer();
      } else {
        endTimeMs = Date.now() + remainingSec * 1000;
        toggleBtn.innerHTML = SVG_PAUSE;
        timerId = setInterval(tick, 500);
      }
    });

    resetBtn.addEventListener('click', () => {
      stopTimer();
      remainingSec = durationMin * 60;
      updateDisplay();
    });

    modeBtns.forEach((btn) => btn.addEventListener('click', () => setDuration(Number(btn.dataset.pomo))));

    if (applyBtn && customInput) {
      applyBtn.addEventListener('click', () => setDuration(customInput.value));
      customInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          setDuration(customInput.value);
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && timerId) tick();
    });

    syncPresetHighlight(durationMin);
    updateDisplay();
  }

  // ---------- Per-Task Browser Notifications ----------
  function initNotifications() {
    const btn = document.getElementById('notifToggleBtn');
    if (!btn) return;

    function updateBtnState() {
      if ('Notification' in window && Notification.permission === 'granted') {
        btn.textContent = 'اعلان‌ها فعال است';
      }
    }
    updateBtnState();

    btn.addEventListener('click', async () => {
      if (!('Notification' in window)) {
        alert('مرورگر شما از اعلان‌ها پشتیبانی نمی‌کند.');
        return;
      }
      const perm = await Notification.requestPermission();
      updateBtnState();
      if (perm === 'granted') {
        playGentleChime();
        new Notification('روزنگار', { body: 'یادآور کارها فعال شد!' });
      }
    });

    function sendSmartDailySummary() {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const todK = todayKey();
      const summaryKey = 'rooznegar_smart_summary_date';
      if (localStorage.getItem(summaryKey) === todK) return;

      const overdue = getOverdueTasks();
      const urgent = state.data.tasks.filter(
        (t) => doesTaskOccurOn(t, todK) && !isTaskDoneOn(t, todK) && t.priority === 'high'
      );
      if (overdue.length === 0 && urgent.length === 0) return;

      localStorage.setItem(summaryKey, todK);
      const parts = [];
      if (overdue.length > 0) parts.push(`${Jalali.toPersianDigits(overdue.length)} کار معوقه`);
      if (urgent.length > 0) parts.push(`${Jalali.toPersianDigits(urgent.length)} کار فوری امروز`);
      new Notification('یادآوری هوشمند روزنگار', {
        body: `شما ${parts.join(' و ')} در انتظار انجام دارید.`,
      });
    }

    sendSmartDailySummary();

    const notified = new Set();
    setInterval(() => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const now = new Date();
      const nowMins = now.getHours() * 60 + now.getMinutes();
      const todK = todayKey();

      const dueTasks = state.data.tasks
        .filter((t) => doesTaskOccurOn(t, todK) && !isTaskDoneOn(t, todK) && Boolean(t.time))
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

      dueTasks.forEach((t) => {
        const offsetMin = t.reminder && t.reminder !== 'none' ? Number(t.reminder) : 0;
        const [th, tm] = t.time.split(':').map(Number);
        const targetMins = th * 60 + tm - offsetMin;
        const stamp = `${t.id}-${todK}-${targetMins}`;

        if (nowMins === targetMins && !notified.has(stamp)) {
          notified.add(stamp);
          playGentleChime();
          const body = offsetMin > 0
            ? `${Jalali.toPersianDigits(offsetMin)} دقیقه تا ساعت ${Jalali.toPersianDigits(t.time)}`
            : `ساعت ${Jalali.toPersianDigits(t.time)}`;
          new Notification(`یادآور: ${t.title}`, { body });
        }
      });
    }, 30000);
  }

  // ---------- PWA Service Worker ----------
  function registerPWA() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
