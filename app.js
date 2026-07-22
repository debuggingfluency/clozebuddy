(function () {
  'use strict';

  var DECK_KEY = 'cloze_standalone_decks';
  var ITEM_KEY = 'cloze_standalone_items';

  var LANG_NAMES = {
    ar: 'Arabic', cs: 'Czech', da: 'Danish', nl: 'Dutch', en: 'English',
    eo: 'Esperanto', fi: 'Finnish', fr: 'French', de: 'German', el: 'Greek',
    he: 'Hebrew', hi: 'Hindi', hu: 'Hungarian', id: 'Indonesian', it: 'Italian',
    ja: 'Japanese', ko: 'Korean', no: 'Norwegian', pl: 'Polish', pt: 'Portuguese',
    ru: 'Russian', es: 'Spanish', sv: 'Swedish', th: 'Thai', tr: 'Turkish',
    uk: 'Ukrainian', vi: 'Vietnamese', zh: 'Chinese'
  };

  var decks = [];
  var items = [];
  var activeDeck = null;

  // ── home screen filter state ──
  var deckSearch = '';
  var deckLangFilter = '';

  // ── deck-creation wizard state ──
  var newDeckWizard = null;

  // ── manage-deck modal state ──
  var manageDeckMessage = '';
  var manageDeckTab = 'overview';
  var addCardsWizard = null;

  // ── export/import state ──
  var pendingImportPayload = null;

  // ── theme ──
  var THEME_KEY = 'cloze_standalone_theme';
  var themeMode = 'system';
  function loadThemeMode() { try { var v = localStorage.getItem(THEME_KEY); return v === 'dark' || v === 'light' ? v : 'system'; } catch (e) { return 'system'; } }
  function applyTheme(mode) {
    var effective = (mode === 'light' || mode === 'dark') ? mode : ((window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', effective);
  }
  function setThemeMode(mode) {
    themeMode = (mode === 'dark' || mode === 'light') ? mode : 'system';
    try { localStorage.setItem(THEME_KEY, themeMode); } catch (e) {}
    applyTheme(themeMode);
  }

  // ── session state ──
  var queue = [], current = null, activity = 'vocabulary', exercise = 'multiple';
  var sessionTotal = 0, sessionLimit = 10, correct = 0, answered = 0;
  var heard = false, completed = false;
  var sessionStartedAt = 0, sessionElapsedMs = 0, sessionPaused = false, sessionActive = false;
  var pendingMastery = {};

  // ── helpers ──
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s || '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uniq(a) { var seen = {}; return (a || []).map(function (x) { return String(x).trim(); }).filter(function (x) { var k = x.toLocaleLowerCase(); if (!x || seen[k]) return false; seen[k] = 1; return true; }); }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function norm(s) { return String(s || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }
  function sameLexeme(a, b) { a = norm(a); b = norm(b); var n = Math.min(a.length, b.length), i = 0; while (i < n && a[i] === b[i]) i++; return i >= Math.max(4, Math.min(7, n - 2)); }
  function langName(code) { return LANG_NAMES[String(code || '').toLowerCase()] || code || 'the target language'; }
  function uid(prefix) { return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
  function downloadJson(name, obj) { var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }
  function distance(a, b) { a = norm(a); b = norm(b); var d = Array(b.length + 1).fill(0).map(function (_, i) { return i; }); for (var i = 1; i <= a.length; i++) { var prev = d[0]; d[0] = i; for (var j = 1; j <= b.length; j++) { var old = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = old; } } return d[b.length]; }

  function copyToClipboard(text, statusEl) {
    function done(ok) { if (statusEl) { statusEl.textContent = ok ? 'Copied!' : 'Could not copy — select the text and copy manually.'; setTimeout(function () { statusEl.textContent = ''; }, 2500); } }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      return;
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      done(ok);
    } catch (e) { done(false); }
  }

  // ── storage ──
  function load() {
    try { decks = JSON.parse(localStorage.getItem(DECK_KEY) || '[]'); } catch (e) { decks = []; }
    try { items = JSON.parse(localStorage.getItem(ITEM_KEY) || '[]'); } catch (e) { items = []; }
    if (!Array.isArray(decks)) decks = [];
    if (!Array.isArray(items)) items = [];
    items.forEach(function (x) { if (!x.srs) x.srs = initialSrs(); if (x.mastery == null) x.mastery = 0; });
  }
  function save() {
    localStorage.setItem(DECK_KEY, JSON.stringify(decks));
    localStorage.setItem(ITEM_KEY, JSON.stringify(items));
  }

  function initialSrs() { return { state: 'new', reps: 0, dueAt: new Date().toISOString(), lastReviewAt: null }; }
  function deck() { return decks.find(function (d) { return d.id === activeDeck; }); }
  function deckItems() { return items.filter(function (x) { return x.deckId === activeDeck; }); }
  function due(list) { var now = Date.now(); return list.filter(function (x) { return new Date((x.srs || {}).dueAt || 0).getTime() <= now; }); }
  function mastery(list) { if (!list.length) return 0; return Math.round(list.reduce(function (n, x) { return n + Math.max(0, Math.min(100, Number(x.mastery) || 0)); }, 0) / list.length); }

  // Mastery/SRS updates from grading are staged in `pendingMastery` during a
  // session and only written to the cards (and persisted) once the whole
  // session completes — an abandoned session shouldn't move the needle.
  function computeMasteryUpdate(card, ok) {
    var intervals = [0, 1, 10, 30, 180];
    var newMastery = ok ? Math.min(100, (Number(card.mastery) || 0) + 25) : 0;
    var level = Math.round(newMastery / 25), days = intervals[level] || 0;
    var srs = Object.assign({}, card.srs || initialSrs());
    srs.state = newMastery === 0 ? 'new' : 'review';
    srs.reps = ok ? Number(srs.reps || 0) + 1 : 0;
    srs.dueAt = days ? new Date(Date.now() + days * 86400000).toISOString() : new Date().toISOString();
    srs.lastReviewAt = new Date().toISOString();
    return { mastery: newMastery, srs: srs };
  }
  function commitPendingMastery() {
    Object.keys(pendingMastery).forEach(function (id) {
      var card = items.find(function (x) { return x.id === id; });
      if (!card) return;
      card.mastery = pendingMastery[id].mastery;
      card.srs = pendingMastery[id].srs;
    });
    pendingMastery = {};
    save();
  }
  function discardPendingMastery() { pendingMastery = {}; }

  // ── modal ──
  function closeModal() { el('cloze-modal-root').innerHTML = ''; }
  function modal(title, body, foot) {
    el('cloze-modal-root').innerHTML = '<div class="cloze-modal-backdrop"><div class="cloze-modal"><div class="cloze-modal-head"><h2 style="margin:0">' + esc(title) + '</h2><button data-modal-close type="button">×</button></div><div class="cloze-modal-body">' + body + '</div><div class="cloze-modal-foot">' + foot + '</div></div></div>';
  }
  function status(msg) { el('cloze-status').textContent = msg || ''; }

  // ── home / deck grid ──
  function distinctDeckLangs() {
    var set = {};
    decks.forEach(function (d) { set[d.lang] = true; });
    return Object.keys(set).sort(function (a, b) { return langName(a).localeCompare(langName(b)); });
  }
  function filteredDecks() {
    var q = norm(deckSearch);
    return decks.filter(function (d) {
      if (deckLangFilter && d.lang !== deckLangFilter) return false;
      if (q && norm(d.name).indexOf(q) === -1 && norm(d.description || '').indexOf(q) === -1) return false;
      return true;
    });
  }
  function deckGridHtml() {
    if (!decks.length) return '<div class="cloze-empty">No decks yet. Click <strong>New deck</strong> to describe what you want to practice, generate a prompt for your favorite LLM, and paste the results back in.</div>';
    var list = filteredDecks();
    if (!list.length) return '<div class="cloze-empty">No decks match your search or filter. <button type="button" id="btn-clear-deck-filters">Clear filters</button></div>';
    return '<div class="cloze-deck-grid">' + list.map(function (d) {
      var cardList = items.filter(function (x) { return x.deckId === d.id; });
      var pct = mastery(cardList);
      return '<div class="cloze-deck">' +
        '<button class="cloze-deck-gear" data-manage-deck="' + esc(d.id) + '" title="Manage deck" aria-label="Manage ' + esc(d.name) + '">⚙</button>' +
        '<h3>' + esc(d.name) + '</h3>' +
        '<div class="cloze-meta">' + esc(langName(d.lang)) + ' · ' + esc(d.description || '') + '</div>' +
        '<div style="margin-top:12px">' + cardList.length + ' card' + (cardList.length === 1 ? '' : 's') + '</div>' +
        '<div class="cloze-meta" style="margin-top:12px">' + pct + '% mastered</div>' +
        '<div class="cloze-deck-progress" title="Average card mastery; four consecutive correct reviews reaches 100%"><span style="width:' + pct + '%"></span></div>' +
        '<div class="cloze-deck-actions"><button class="primary" data-deck="' + esc(d.id) + '" ' + (cardList.length ? '' : 'disabled') + '>Practice</button></div>' +
        '</div>';
    }).join('') + '</div>';
  }
  function renderDeckGrid() { var c = el('deck-grid-container'); if (c) c.innerHTML = deckGridHtml(); }
  function renderHome() {
    el('app-shell').classList.remove('cloze-session-active');
    el('cloze-game').innerHTML = '';
    var langs = distinctDeckLangs();
    var toolbar = '<div class="cloze-toolbar">' +
      '<input id="deck-search-input" type="search" placeholder="Search decks…" value="' + esc(deckSearch) + '">' +
      '<select id="deck-lang-filter" aria-label="Filter by language"><option value="">All languages</option>' + langs.map(function (c) { return '<option value="' + esc(c) + '"' + (c === deckLangFilter ? ' selected' : '') + '>' + esc(langName(c)) + '</option>'; }).join('') + '</select>' +
      '<button class="primary" data-new-deck type="button">New deck</button>' +
      '</div><div id="deck-grid-container">' + deckGridHtml() + '</div>';
    el('cloze-library').innerHTML = toolbar;
  }

  // ── generation prompt builder ──
  // Shared 1-10-then-every-5 option pattern, so every "how many cards"
  // dropdown in the app (deck creation, generate-more, practice session)
  // offers the same set of choices.
  function countOptions(max) {
    var opts = [];
    for (var n = 1; n <= max; n++) { if (n <= 10 || n % 5 === 0) opts.push(n); }
    if (!opts.length || opts[opts.length - 1] !== max) opts.push(max);
    return opts;
  }
  function countSelectField(id, label, value, max) {
    var opts = countOptions(max), selected = String(Math.max(1, Math.min(Number(value) || 1, max)));
    return '<label class="cloze-field"><span>' + esc(label) + '</span><select id="' + id + '">' + opts.map(function (n) { return '<option value="' + n + '"' + (String(n) === selected ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>';
  }
  function cardCountField(id, value) { return countSelectField(id, 'Number of cards', value || 15, 50); }
  function langField(id, value) {
    var codes = Object.keys(LANG_NAMES).sort(function (a, b) { return LANG_NAMES[a].localeCompare(LANG_NAMES[b]); });
    return '<label class="cloze-field"><span>Language</span><select id="' + id + '">' + codes.map(function (c) { return '<option value="' + c + '"' + (c === value ? ' selected' : '') + '>' + LANG_NAMES[c] + '</option>'; }).join('') + '</select></label>';
  }
  function sessionCountField(max, value) { return countSelectField('cloze-session-count', 'Cards this lesson', value, max); }
  function buildGeneratePrompt(langCode, description, count, excludeTargets) {
    var name = langName(langCode);
    var exclude = (excludeTargets && excludeTargets.length) ? ('\nAvoid reusing any of these existing target words/phrases:\n' + JSON.stringify(excludeTargets)) : '';
    return [
      'You are creating a cloze-deletion sentence deck for a language-learning app.',
      'Target language: ' + name + ' (BCP-47 code: ' + langCode + ').',
      'Deck focus / instructions: ' + (description || '(no specific focus - use varied, useful, level-appropriate sentences)'),
      '',
      'Generate exactly ' + count + ' distinct cloze cards. For each card:',
      '- Pick ONE target word or short phrase that will be hidden from the learner.',
      '- Write one natural sentence in ' + name + ' that uses the target exactly once.',
      '- Give an accurate English translation of the full sentence.',
      '- In "caseOptions", list up to 3 WRONG multiple-choice options — other inflections of the same word, or similarly themed words a learner could plausibly confuse with the answer.',
      'IMPORTANT: "caseOptions" must NEVER contain the target word/phrase itself, in any form (no exact repeats, no case changes, no re-spacing). It is a list of incorrect answers only — do not include the correct answer anywhere in that list.',
      'Use a different target word/phrase for every card.' + exclude,
      '',
      'Respond with ONLY a JSON object in exactly this shape - no markdown code fences, no commentary before or after:',
      '{',
      '  "deck": {"name": "short deck name", "description": "one-sentence deck description"},',
      '  "items": [',
      '    {"target": "hablo", "sentence": "Yo hablo espanol todos los dias.", "translation": "I speak Spanish every day.", "caseOptions": ["hablas", "habla", "hablamos"]}',
      '  ]',
      '}',
      'Return exactly ' + count + ' entries in "items". Output raw JSON only.'
    ].join('\n');
  }
  // ── JSON import / parsing ──
  function clozeImportSchema() {
    return {
      '$schema': 'https://json-schema.org/draft/2020-12/schema',
      title: 'ClozeBuddy Standalone Deck Import',
      type: 'object', required: ['items'], additionalProperties: true,
      properties: {
        deck: { type: 'object', additionalProperties: true, properties: { name: { type: 'string' }, description: { type: 'string' }, lang: { type: 'string', description: 'BCP-47 language code, such as es, ru, ja, or fr.' } } },
        items: {
          type: 'array', minItems: 1, items: {
            type: 'object', required: ['target', 'sentence'], additionalProperties: true,
            properties: {
              target: { type: 'string', description: 'The answer word or phrase hidden during practice.' },
              sentence: { type: 'string', description: 'Full sentence containing the target. {{target}} markup is also accepted.' },
              translation: { type: 'string' },
              caseOptions: { type: 'array', items: { type: 'string' }, description: 'Optional multiple-choice distractors — incorrect options only. Must NOT include the target itself.' },
              mastery: { type: 'number', minimum: 0, maximum: 100 }
            }
          }
        }
      },
      examples: [{ deck: { name: 'Everyday past tense', description: 'Short natural sentences for review', lang: 'es' }, items: [{ target: 'comi', sentence: 'Ayer comi arroz con verduras.', translation: 'Yesterday I ate rice with vegetables.', caseOptions: ['como', 'comere', 'comimos'] }] }]
    };
  }
  function importPayloadItems(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.items)) return payload.items;
    if (payload && Array.isArray(payload.sentences)) return payload.sentences;
    if (payload && Array.isArray(payload.cards)) return payload.cards;
    return [];
  }
  function targetFromImportedRow(row, sentence) {
    var target = String(row.target || row.answer || row.word || '').trim(), m;
    if (target) return target;
    m = String(row.cloze || row.text || '').match(/\{\{\s*([^{}]+?)\s*\}\}/);
    if (m) return m[1].trim();
    m = String(sentence || '').match(/\{\{\s*([^{}]+?)\s*\}\}/);
    return m ? m[1].trim() : '';
  }
  function sentenceFromImportedRow(row) {
    return String(row.sentence || row.text || row.front || row.cloze || '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, '$1').replace(/\s+/g, ' ').trim();
  }
  function normalizeImportedCloze(row, d, seen) {
    var sentence = sentenceFromImportedRow(row), target = targetFromImportedRow(row, sentence), key;
    if (!sentence || !target) return null;
    key = norm(sentence) + '||' + norm(target);
    if (seen[key]) return null;
    seen[key] = 1;
    return {
      id: uid('cloze'), deckId: d.id, lang: String(row.lang || d.lang || 'und'),
      target: target, sentence: sentence, translation: String(row.translation || row.back || row.meaning || ''),
      caseOptions: uniq(row.caseOptions || row.options || []),
      mastery: Math.max(0, Math.min(100, Number(row.mastery) || 0)),
      createdAt: row.createdAt || new Date().toISOString(), srs: row.srs || initialSrs()
    };
  }
  function readJsonFromTextarea(id) {
    var text = (el(id) && el(id).value || '').trim();
    if (!text) return null;
    var blocks = [], m, re = /```(?:json)?\s*([\s\S]*?)```/gi;
    while ((m = re.exec(text)) !== null) blocks.push(m[1]);
    blocks.push(text);
    for (var i = blocks.length - 1; i >= 0; i--) { try { return JSON.parse(blocks[i]); } catch (e) {} }
    throw new Error('That does not look like valid JSON. Paste the model\'s raw JSON response.');
  }

  // ── deck creation wizard ──
  function createDeckModal() {
    newDeckWizard = { step: 'basics', name: '', lang: 'es', mode: '', description: '', count: 15, prompt: '', json: '' };
    renderNewDeckWizard();
  }
  function wizardError(msg) { var box = el('wizard-error'); if (box) box.textContent = msg || ''; }
  function syncWizardFields() {
    var w = newDeckWizard; if (!w) return;
    if (el('wiz-name')) w.name = el('wiz-name').value.trim();
    if (el('wiz-lang')) w.lang = el('wiz-lang').value;
    if (el('wiz-description')) w.description = el('wiz-description').value.trim();
    if (el('wiz-count')) w.count = Number(el('wiz-count').value) || w.count;
    if (el('wiz-json')) w.json = el('wiz-json').value;
  }
  var WIZARD_BACK = { mode: 'basics', 'gen-describe': 'mode', 'gen-prompt': 'gen-describe', 'gen-paste': 'gen-prompt', 'import': 'mode' };
  function renderNewDeckWizard() {
    var w = newDeckWizard, body, foot;
    var errorHtml = '<div class="cloze-danger cloze-meta" id="wizard-error" style="min-height:16px;margin-bottom:6px"></div>';
    var backBtn = WIZARD_BACK[w.step] ? '<button data-wiz-back type="button">← Back</button>' : '';

    if (w.step === 'basics') {
      body = errorHtml +
        '<label class="cloze-field">Deck name<input id="wiz-name" maxlength="80" placeholder="Everyday phrases" value="' + esc(w.name) + '"></label>' +
        '<div class="cloze-form-grid">' + langField('wiz-lang', w.lang) + '</div>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button><button class="primary" data-wiz-next="basics" type="button">Next →</button>';
    } else if (w.step === 'mode') {
      body = errorHtml + '<p class="cloze-meta">How do you want to build this deck?</p>' +
        '<div class="cloze-choice-row" style="grid-template-columns:1fr 1fr">' +
        '<button class="cloze-choice" data-wiz-mode="generate" type="button">Generate with an LLM<small>Describe the deck, copy a prompt, paste results back</small></button>' +
        '<button class="cloze-choice" data-wiz-mode="import" type="button">Import JSON<small>Paste or upload cards you already have</small></button>' +
        '</div>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button>';
    } else if (w.step === 'gen-describe') {
      body = errorHtml +
        '<label class="cloze-field">Describe what this deck should practice<textarea id="wiz-description" placeholder="e.g. Short natural present-tense sentences about daily routines, beginner level">' + esc(w.description) + '</textarea></label>' +
        '<div class="cloze-form-grid">' + cardCountField('wiz-count', w.count) + '</div>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button><button class="primary" data-wiz-next="gen-describe" type="button">Generate prompt →</button>';
    } else if (w.step === 'gen-prompt') {
      body = errorHtml +
        '<h4>Copy this prompt into ChatGPT, Claude, Gemini, or any LLM</h4>' +
        '<pre class="cloze-prompt-box" id="generate-prompt-text">' + esc(w.prompt) + '</pre>' +
        '<div class="cloze-copy-row"><button type="button" id="btn-copy-prompt">Copy prompt</button><span class="cloze-meta" id="copy-prompt-status"></span></div>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button><button class="primary" data-wiz-next="gen-prompt" type="button">Next: paste results →</button>';
    } else if (w.step === 'gen-paste') {
      body = errorHtml +
        '<label class="cloze-field">Paste the JSON response you got back<textarea id="wiz-json" spellcheck="false" placeholder="Paste the JSON response here">' + esc(w.json) + '</textarea></label>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button><button class="primary" data-wiz-create type="button">Create deck</button>';
    } else if (w.step === 'import') {
      body = errorHtml +
        '<div class="cloze-import-panel">' +
        '<div class="cloze-import-head"><div><strong>Import JSON cards</strong><span class="cloze-field-help">Paste JSON below or upload a file exported from elsewhere.</span></div>' +
        '<div class="cloze-import-actions"><button data-show-cloze-schema type="button">View schema</button><button data-download-cloze-schema type="button">Download schema</button></div></div>' +
        '<label class="cloze-field">JSON<textarea id="wiz-json" spellcheck="false" placeholder="Paste cloze deck JSON here">' + esc(w.json) + '</textarea></label>' +
        '<label class="cloze-field">Upload JSON file<input id="wiz-json-file" type="file" accept="application/json,.json"></label>' +
        '</div>';
      foot = backBtn + '<button data-modal-close type="button">Cancel</button><button class="primary" data-wiz-create type="button">Create deck</button>';
    }
    modal('New deck', '<div class="cloze-wizard-step">' + body + '</div>', foot);
  }
  function wizardNext(from) {
    syncWizardFields();
    var w = newDeckWizard;
    if (from === 'basics') {
      if (!w.name) { wizardError('Give the deck a name first.'); el('wiz-name').focus(); return; }
      w.step = 'mode';
    } else if (from === 'gen-describe') {
      w.prompt = buildGeneratePrompt(w.lang, w.description, w.count, []);
      w.step = 'gen-prompt';
    } else if (from === 'gen-prompt') {
      w.step = 'gen-paste';
    }
    renderNewDeckWizard();
  }
  function wizardBack() {
    syncWizardFields();
    var w = newDeckWizard, prev = WIZARD_BACK[w.step];
    if (!prev) return;
    w.step = prev;
    renderNewDeckWizard();
  }
  function wizardSetMode(mode) {
    syncWizardFields();
    var w = newDeckWizard;
    w.mode = mode;
    w.step = mode === 'generate' ? 'gen-describe' : 'import';
    renderNewDeckWizard();
  }
  function createDeckFromWizard() {
    syncWizardFields();
    var w = newDeckWizard;
    try {
      var payload = readJsonFromTextarea('wiz-json');
      if (!payload) { wizardError('Paste the JSON ' + (w.mode === 'generate' ? 'you got back from the LLM' : 'for your deck') + ' first.'); return; }
      var rows = importPayloadItems(payload);
      if (!rows.length) throw new Error('JSON must contain an items array with at least one card.');
      var d = { id: uid('deck'), name: w.name, lang: w.lang, description: String((payload && payload.deck && payload.deck.description) || w.description || ''), createdAt: new Date().toISOString() };
      var seen = {}, added = [];
      rows.forEach(function (row) { var card = normalizeImportedCloze(row || {}, d, seen); if (card) added.push(card); });
      if (!added.length) throw new Error('No valid cards found. Each item needs a sentence and target.');
      decks.push(d);
      items = items.concat(added);
      activeDeck = d.id;
      save();
      newDeckWizard = null;
      closeModal();
      renderHome();
      status('Added ' + added.length + ' card' + (added.length === 1 ? '' : 's') + ' to "' + d.name + '".');
    } catch (e) {
      wizardError(e.message || String(e));
    }
  }
  function showClozeImportSchema() {
    modal('Cloze JSON schema', '<p class="cloze-meta">Required fields for each item are <strong>target</strong> and <strong>sentence</strong>; translation and caseOptions are optional but recommended.</p><pre class="cloze-schema-code">' + esc(JSON.stringify(clozeImportSchema(), null, 2)) + '</pre>', '<button data-modal-close type="button">Close</button><button class="primary" data-download-cloze-schema type="button">Download schema</button>');
  }

  // ── manage deck ──
  function freshAddWizard() {
    return { step: 'mode', mode: '', description: '', count: 15, prompt: '', json: '', target: '', sentence: '', translation: '', options: '', addedThisSession: 0 };
  }
  var ADD_WIZARD_BACK = { 'generate-describe': 'mode', 'generate-prompt': 'generate-describe', 'generate-paste': 'generate-prompt', 'import': 'mode', 'manual': 'mode' };
  function manageDeck(id, resetTab) {
    activeDeck = id;
    if (resetTab) { manageDeckTab = 'overview'; addCardsWizard = null; }
    var d = deck();
    if (!d) { renderHome(); return; }
    var list = deckItems();
    var seen = {}, dupCount = 0;
    list.forEach(function (x) { var key = norm(x.target); if (!key) return; if (seen[key]) dupCount++; else seen[key] = 1; });

    var body = '<div class="cloze-meta" id="manage-msg" style="min-height:16px">' + esc(manageDeckMessage) + '</div>' +
      '<div class="cloze-tabs" style="grid-template-columns:1fr 1fr 1fr" role="tablist" aria-label="Deck sections">' +
      '<button class="' + (manageDeckTab === 'overview' ? 'active' : '') + '" data-manage-tab="overview" type="button">Overview</button>' +
      '<button class="' + (manageDeckTab === 'sentences' ? 'active' : '') + '" data-manage-tab="sentences" type="button">Sentences (' + list.length + ')</button>' +
      '<button class="' + (manageDeckTab === 'add' ? 'active' : '') + '" data-manage-tab="add" type="button">Add</button>' +
      '</div>';
    manageDeckMessage = '';

    var inner;
    if (manageDeckTab === 'sentences') {
      var entries = list.length ? list.map(function (x) {
        return '<div class="cloze-entry"><div><strong>' + esc(x.target) + '</strong> <span class="cloze-meta">' + (Number(x.mastery) || 0) + '% mastered</span><div>' + esc(x.sentence) + '</div><div class="cloze-meta">' + esc(x.translation) + '</div></div><div class="cloze-entry-actions"><button data-entry-known="' + esc(x.id) + '" type="button">Known</button><button class="cloze-danger" data-entry-delete="' + esc(x.id) + '" type="button">Delete</button></div></div>';
      }).join('') : '<div class="cloze-meta" style="padding:14px">No cards in this deck yet.</div>';
      inner = '<div class="cloze-entry-table">' + entries + '</div>';
    } else if (manageDeckTab === 'add') {
      if (!addCardsWizard) addCardsWizard = freshAddWizard();
      inner = addWizardBody();
    } else {
      inner = '<label class="cloze-field">Deck name<input id="manage-cloze-name" maxlength="80" value="' + esc(d.name || '') + '"></label>' +
        '<label class="cloze-field">Description<textarea id="manage-cloze-description">' + esc(d.description || '') + '</textarea></label>' +
        '<div class="cloze-form-grid">' + langField('manage-cloze-lang', d.lang) + '</div>';
    }
    body += '<div class="cloze-wizard-step">' + inner + '</div>';

    var footLeft = '<button class="cloze-danger" data-delete-deck type="button">Delete deck</button>' +
      '<button data-prune-duplicates type="button" ' + (dupCount ? '' : 'disabled') + '>Remove duplicates (' + dupCount + ')</button>';
    var footRight = '<button data-modal-close type="button">Close</button><button class="primary" data-deck="' + esc(d.id) + '" type="button" ' + (list.length ? '' : 'disabled') + '>Practice</button>';
    modal(d.name, body, '<div class="cloze-footer-group cloze-footer-left">' + footLeft + '</div><div class="cloze-footer-group cloze-footer-right">' + footRight + '</div>');
  }

  function saveManageDeckMeta() {
    var d = deck(); if (!d) return;
    var nameEl = el('manage-cloze-name'), descEl = el('manage-cloze-description'), langEl = el('manage-cloze-lang');
    if (nameEl) { var newName = nameEl.value.trim(); if (newName) d.name = newName; }
    if (descEl) d.description = descEl.value.trim();
    if (langEl) d.lang = langEl.value;
    save();
  }

  // ── "Add" tab: a wizard for appending cards to the currently open deck ──
  function addWizardError(msg) { var box = el('add-wizard-error'); if (box) box.textContent = msg || ''; }
  function syncAddWizardFields() {
    var w = addCardsWizard; if (!w) return;
    if (el('addwiz-description')) w.description = el('addwiz-description').value.trim();
    if (el('addwiz-count')) w.count = Number(el('addwiz-count').value) || w.count;
    if (el('addwiz-json')) w.json = el('addwiz-json').value;
    if (el('addwiz-target')) w.target = el('addwiz-target').value;
    if (el('addwiz-sentence')) w.sentence = el('addwiz-sentence').value;
    if (el('addwiz-translation')) w.translation = el('addwiz-translation').value;
    if (el('addwiz-options')) w.options = el('addwiz-options').value;
  }
  function addWizardBody() {
    var w = addCardsWizard;
    var errorHtml = '<div class="cloze-danger cloze-meta" id="add-wizard-error" style="min-height:16px;margin-bottom:6px"></div>';
    var backBtn = ADD_WIZARD_BACK[w.step] ? '<button data-addwiz-back type="button">← Back</button>' : '';
    if (w.step === 'mode') {
      return errorHtml + '<p class="cloze-meta">How do you want to add cards to this deck?</p>' +
        '<div class="cloze-choice-row" style="grid-template-columns:1fr 1fr 1fr">' +
        '<button class="cloze-choice" data-addwiz-mode="generate" type="button">Generate with an LLM<small>Describe, copy a prompt, paste results back</small></button>' +
        '<button class="cloze-choice" data-addwiz-mode="import" type="button">Import JSON<small>Paste or upload cards you already have</small></button>' +
        '<button class="cloze-choice" data-addwiz-mode="manual" type="button">Add manually<small>Type in one card at a time</small></button>' +
        '</div>';
    }
    if (w.step === 'generate-describe') {
      return errorHtml + backBtn +
        '<label class="cloze-field">Describe what these cards should practice<textarea id="addwiz-description" placeholder="e.g. More sentences about food, similar to the rest of this deck">' + esc(w.description) + '</textarea></label>' +
        '<div class="cloze-form-grid">' + cardCountField('addwiz-count', w.count) + '</div>' +
        '<button class="primary" data-addwiz-build-prompt type="button">Generate prompt →</button>';
    }
    if (w.step === 'generate-prompt') {
      return errorHtml + backBtn +
        '<h4>Copy this prompt into ChatGPT, Claude, Gemini, or any LLM</h4>' +
        '<pre class="cloze-prompt-box" id="addwiz-prompt-text">' + esc(w.prompt) + '</pre>' +
        '<div class="cloze-copy-row"><button type="button" id="btn-copy-addwiz-prompt">Copy prompt</button><span class="cloze-meta" id="copy-addwiz-prompt-status"></span></div>' +
        '<button class="primary" data-addwiz-next-paste type="button" style="margin-top:10px">Next: paste results →</button>';
    }
    if (w.step === 'generate-paste' || w.step === 'import') {
      var importPanel = w.step === 'import' ? '<div class="cloze-import-actions" style="margin-bottom:10px"><button data-show-cloze-schema type="button">View schema</button><button data-download-cloze-schema type="button">Download schema</button></div>' : '';
      var label = w.step === 'import' ? 'Paste cloze deck JSON' : 'Paste the JSON response you got back';
      var upload = w.step === 'import' ? '<label class="cloze-field">Upload JSON file<input id="addwiz-json-file" type="file" accept="application/json,.json"></label>' : '';
      return errorHtml + backBtn + importPanel +
        '<label class="cloze-field">' + label + '<textarea id="addwiz-json" spellcheck="false" placeholder="Paste JSON here">' + esc(w.json) + '</textarea></label>' +
        upload +
        '<button class="primary" data-addwiz-create type="button">Add cards to deck</button>';
    }
    if (w.step === 'manual') {
      var addedNote = w.addedThisSession ? '<div class="cloze-meta">Added ' + w.addedThisSession + ' card' + (w.addedThisSession === 1 ? '' : 's') + ' so far.</div>' : '';
      return errorHtml + backBtn + addedNote +
        '<label class="cloze-field">Target word/phrase (must appear in the sentence)<input id="addwiz-target" placeholder="palabra" value="' + esc(w.target) + '"></label>' +
        '<label class="cloze-field">Sentence<input id="addwiz-sentence" placeholder="Full sentence containing the target, or use {{target}}" value="' + esc(w.sentence) + '"></label>' +
        '<label class="cloze-field">Translation (optional)<input id="addwiz-translation" placeholder="English translation" value="' + esc(w.translation) + '"></label>' +
        '<label class="cloze-field">Extra multiple-choice options (optional, comma separated)<input id="addwiz-options" placeholder="option1, option2" value="' + esc(w.options) + '"></label>' +
        '<button class="primary" data-addwiz-add-manual type="button">Add card</button> ' +
        '<button data-addwiz-view-sentences type="button">Done — view sentences →</button>';
    }
    return errorHtml;
  }
  function addWizardSetMode(mode) {
    syncAddWizardFields();
    var w = addCardsWizard;
    w.mode = mode;
    w.step = mode === 'generate' ? 'generate-describe' : mode;
    manageDeck(activeDeck);
  }
  function addWizardBack() {
    syncAddWizardFields();
    var w = addCardsWizard, prev = ADD_WIZARD_BACK[w.step];
    if (!prev) return;
    w.step = prev;
    manageDeck(activeDeck);
  }
  function addWizardBuildPrompt() {
    syncAddWizardFields();
    var d = deck(); if (!d) return;
    var w = addCardsWizard;
    w.prompt = buildGeneratePrompt(d.lang, w.description, w.count, deckItems().map(function (x) { return x.target; }));
    w.step = 'generate-prompt';
    manageDeck(activeDeck);
  }
  function addWizardCreate() {
    syncAddWizardFields();
    var d = deck(); if (!d) return;
    var w = addCardsWizard;
    try {
      var payload = readJsonFromTextarea('addwiz-json');
      if (!payload) { addWizardError('Paste the JSON ' + (w.mode === 'generate' ? 'you got back from the LLM' : 'for these cards') + ' first.'); return; }
      var rows = importPayloadItems(payload);
      if (!rows.length) throw new Error('JSON must contain an items array with at least one card.');
      var seen = {}, added = [];
      rows.forEach(function (row) { var card = normalizeImportedCloze(row || {}, d, seen); if (card) added.push(card); });
      if (!added.length) throw new Error('No valid new cards found in that JSON.');
      items = items.concat(added);
      save();
      manageDeckMessage = 'Added ' + added.length + ' card' + (added.length === 1 ? '' : 's') + ' to ' + d.name + '.';
      manageDeckTab = 'sentences';
      addCardsWizard = null;
      manageDeck(activeDeck);
    } catch (e) {
      addWizardError(e.message || String(e));
    }
  }
  function addWizardAddManual() {
    syncAddWizardFields();
    var d = deck(); if (!d) return;
    var w = addCardsWizard;
    var target = w.target.trim(), sentence = w.sentence.trim(), translation = w.translation.trim();
    var options = uniq(w.options.split(','));
    if (!target) { el('addwiz-target').focus(); addWizardError('Give the card a target word.'); return; }
    if (!sentence) { el('addwiz-sentence').focus(); addWizardError('Give the card a sentence.'); return; }
    var card = normalizeImportedCloze({ target: target, sentence: sentence, translation: translation, caseOptions: options, lang: d.lang }, d, {});
    if (!card) { addWizardError('That sentence must contain the target word, or use {{target}} markup.'); return; }
    items.push(card);
    save();
    w.addedThisSession++;
    w.target = ''; w.sentence = ''; w.translation = ''; w.options = '';
    manageDeck(activeDeck);
  }
  function confirmDeckDelete() {
    var d = deck(); if (!d) return;
    var count = deckItems().length;
    modal('Delete ' + d.name + '?', '<p>This permanently deletes <strong>' + count + ' card' + (count === 1 ? '' : 's') + '</strong> in this deck.</p><p class="cloze-meta">This cannot be undone.</p>', '<button data-manage-deck="' + esc(d.id) + '" type="button">Cancel</button><button class="cloze-danger" data-confirm-delete-deck type="button">Yes, delete deck</button>');
  }

  // ── settings: theme + export/import (whole session) ──
  var settingsTab = 'export';
  function settingsModal() {
    var body = '<label class="cloze-field">Theme<select id="settings-theme">' +
      ['system', 'dark', 'light'].map(function (v) { return '<option value="' + v + '"' + (v === themeMode ? ' selected' : '') + '>' + (v === 'system' ? 'Match system' : v === 'dark' ? 'Dark' : 'Light') + '</option>'; }).join('') +
      '</select></label>' +
      '<div class="cloze-tabs" role="tablist" aria-label="Backup">' +
      '<button class="' + (settingsTab === 'export' ? 'active' : '') + '" data-settings-tab="export" type="button">Export</button>' +
      '<button class="' + (settingsTab === 'import' ? 'active' : '') + '" data-settings-tab="import" type="button">Import</button>' +
      '</div><div class="cloze-wizard-step">' +
      '<div class="cloze-meta" id="io-message" style="min-height:16px"></div>';
    if (settingsTab === 'export') {
      body += '<p class="cloze-meta">Download every deck and card stored in this browser as one JSON file.</p>' +
        '<button type="button" class="primary" id="btn-export-data">Download backup (.json)</button>';
    } else {
      body += '<p class="cloze-meta">Restoring a backup replaces every deck and card currently stored in this browser.</p>' +
        '<label class="cloze-field">JSON<textarea id="io-json" spellcheck="false" placeholder="Paste a backup JSON here"></textarea></label>' +
        '<label class="cloze-field">Upload JSON file<input id="io-json-file" type="file" accept="application/json,.json"></label>' +
        '<button type="button" class="cloze-danger" id="btn-import-data">Replace all data</button>';
    }
    body += '</div>';
    modal('Settings', body, '<button data-modal-close type="button">Close</button>');
  }
  function exportAllData() {
    downloadJson('clozebuddy-backup-' + new Date().toISOString().slice(0, 10) + '.json', { exportedAt: new Date().toISOString(), decks: decks, items: items });
    var msg = el('io-message'); if (msg) msg.textContent = 'Backup downloaded.';
  }
  function reviewImportAllData() {
    var msg = el('io-message');
    try {
      var payload = readJsonFromTextarea('io-json');
      if (!payload || !Array.isArray(payload.decks) || !Array.isArray(payload.items)) throw new Error('That JSON does not look like a ClozeBuddy backup (expected an object with "decks" and "items" arrays).');
      pendingImportPayload = payload;
      modal('Replace all data?',
        '<p>This replaces <strong>' + decks.length + ' deck' + (decks.length === 1 ? '' : 's') + '</strong> currently stored in this browser with <strong>' + payload.decks.length + ' deck' + (payload.decks.length === 1 ? '' : 's') + '</strong> from the backup.</p><p class="cloze-meta">This cannot be undone.</p>',
        '<button type="button" id="btn-cancel-import">Cancel</button><button type="button" class="cloze-danger" id="btn-confirm-import">Yes, replace everything</button>');
    } catch (e) {
      if (msg) msg.textContent = e.message || String(e);
    }
  }
  function confirmImportAllData() {
    if (!pendingImportPayload) { closeModal(); return; }
    decks = Array.isArray(pendingImportPayload.decks) ? pendingImportPayload.decks : [];
    items = Array.isArray(pendingImportPayload.items) ? pendingImportPayload.items : [];
    items.forEach(function (x) { if (!x.srs) x.srs = initialSrs(); if (x.mastery == null) x.mastery = 0; });
    pendingImportPayload = null;
    activeDeck = null;
    save();
    closeModal();
    renderHome();
    status('Restored ' + decks.length + ' deck' + (decks.length === 1 ? '' : 's') + ' from backup.');
  }

  // ── practice session ──
  function optionsScreen() {
    activity = 'vocabulary'; exercise = 'multiple';
    var max = Math.max(1, deckItems().length), value = Math.min(10, max);
    modal('Practice ' + deck().name,
      '<p class="cloze-meta">How do you want to practice?</p>' +
      '<div class="cloze-choice-row" data-activity>' +
      '<button class="cloze-choice active" data-value="vocabulary">Vocabulary<small>Read and complete the sentence</small></button>' +
      '<button class="cloze-choice" data-value="listening">Listening<small>Hear it, then complete or transcribe</small></button>' +
      '</div>' +
      '<div id="cloze-exercise-options"><div class="cloze-meta">Answer style</div><div class="cloze-choice-row" data-exercise>' +
      '<button class="cloze-choice active" data-value="multiple">Multiple choice</button>' +
      '<button class="cloze-choice" data-value="input">Text input</button>' +
      '<button class="cloze-choice" data-value="transcript" style="display:none">Transcript</button>' +
      '</div></div>' +
      sessionCountField(max, value) +
      '<div class="cloze-meta">Due cards are shown first; choosing more cards lets you repeat earlier ones.</div>',
      '<button data-modal-close type="button">Cancel</button><button class="primary" data-begin-cloze type="button">Play →</button>');
  }
  function playRoot() { return el('cloze-practice-body') || el('cloze-game'); }
  function start() {
    sessionLimit = Math.max(1, Number(el('cloze-session-count').value) || 10);
    var all = deckItems(), dueNow = due(all), seen = {};
    dueNow.forEach(function (x) { seen[x.id] = 1; });
    queue = dueNow.concat(all.filter(function (x) { return !seen[x.id]; }).sort(function (a, b) { return new Date(a.srs.dueAt) - new Date(b.srs.dueAt); })).slice(0, sessionLimit);
    sessionTotal = queue.length; correct = 0; answered = 0; sessionElapsedMs = 0; sessionPaused = false;
    pendingMastery = {};
    sessionActive = true; sessionStartedAt = Date.now();
    closeModal();
    el('app-shell').classList.add('cloze-session-active');
    el('cloze-library').innerHTML = ''; el('cloze-game').innerHTML = '';
    next();
  }
  function blank(sentence, target) { var re = new RegExp('(^|[^\\p{L}\\p{N}])' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'iu'); return sentence.replace(re, '$1_____'); }
  function transcriptHint(s) { return String(s).replace(/[\p{L}\p{N}]/gu, '_'); }
  // Some imported/generated sentences store a blank placeholder instead of
  // the real target word — reconstruct the full sentence so transcript mode
  // (and TTS) never reveal or read out a blank.
  function resolvedSentence(card) {
    var sentence = String(card.sentence || ''), target = String(card.target || '');
    if (!target) return sentence;
    var hasTarget = new RegExp('(^|[^\\p{L}\\p{N}])' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'iu').test(sentence);
    if (hasTarget) return sentence;
    var blankPattern = /_{2,}|\{\{\s*[^{}]*\s*\}\}|\[\s*(?:blank|target|\.\.\.)\s*\]/i;
    if (blankPattern.test(sentence)) return sentence.replace(blankPattern, target);
    return sentence ? sentence + ' ' + target : target;
  }
  function inputMarkup(answer, inline) { var width = Math.max(3, Array.from(String(answer || '')).length + 1); return '<div class="cloze-input-wrap"' + (inline ? ' style="--cloze-chars:' + width + 'ch"' : '') + '><div class="cloze-input-mirror" id="cloze-input-mirror" aria-hidden="true"></div><input class="cloze-input" id="cloze-answer-input" autocomplete="off" spellcheck="false" placeholder=""></div>'; }
  function sentenceWithInput(sentence, target) { var lower = sentence.toLocaleLowerCase(), needle = target.toLocaleLowerCase(), at = lower.indexOf(needle); if (at < 0) return esc(sentence) + ' ' + inputMarkup(target, true); return esc(sentence.slice(0, at)) + inputMarkup(target, true) + esc(sentence.slice(at + target.length)); }
  function postActions() { return '<div class="cloze-result-actions" data-post-answer style="display:none"><button data-known type="button">✓ Known</button><button class="cloze-danger" data-delete-current type="button">Delete card</button></div>'; }
  function liveElapsed() { return sessionElapsedMs + (sessionStartedAt ? Date.now() - sessionStartedAt : 0); }
  function clockText(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function updateTimer() { var b = el('cloze-session-timer'); if (!b) return; b.textContent = (sessionPaused ? '▶ ' : '⏸ ') + clockText(liveElapsed()); b.classList.toggle('paused', sessionPaused); b.title = sessionPaused ? 'Resume timer' : 'Pause timer'; }
  function flushElapsed() { if (sessionStartedAt) { sessionElapsedMs += Math.max(0, Date.now() - sessionStartedAt); sessionStartedAt = 0; } }
  function toggleTimer() { if (!sessionActive) return; if (sessionPaused) { sessionPaused = false; sessionStartedAt = Date.now(); } else { flushElapsed(); sessionPaused = true; } updateTimer(); }
  function resumeTimer() { if (!sessionActive || !sessionPaused) return; sessionPaused = false; sessionStartedAt = Date.now(); updateTimer(); }
  function formatElapsed(ms) { var total = Math.max(0, Math.round(ms / 1000)), mins = Math.floor(total / 60), secs = total % 60; return mins ? mins + 'm ' + String(secs).padStart(2, '0') + 's' : secs + 's'; }
  function shell(body) {
    var done = !current, n = done ? sessionTotal : sessionTotal - queue.length, pct = done ? 100 : (sessionTotal ? Math.round((n - 1) / sessionTotal * 100) : 0);
    var controls = done ? '' : '<button class="cloze-timer' + (sessionPaused ? ' paused' : '') + '" id="cloze-session-timer" data-cloze-timer type="button">' + (sessionPaused ? '▶ ' : '⏸ ') + clockText(liveElapsed()) + '</button><button data-exit-practice type="button">Exit</button>';
    return '<div class="cloze-card"><div class="cloze-session-top"><span>' + n + ' / ' + sessionTotal + '</span><div class="cloze-progress-track"><div class="cloze-progress-fill" style="width:' + pct + '%"></div></div><span>✓ ' + correct + ' &nbsp; × ' + (answered - correct) + '</span>' + controls + '</div><div class="cloze-stage">' + body + '</div></div>';
  }
  function next() {
    current = queue.shift() || null; heard = false; completed = false;
    if (!current) {
      sessionActive = false;
      flushElapsed();
      commitPendingMastery();
      playRoot().innerHTML = shell('<div class="cloze-sentence">Session complete</div><div class="cloze-translation">' + correct + ' correct out of ' + answered + '</div><div class="cloze-meta" style="margin-top:8px">Time: ' + formatElapsed(sessionElapsedMs) + '</div><button class="primary" data-return-home style="margin-top:18px" type="button">Return to decks</button>');
      return;
    }
    if (activity === 'listening') renderHear(); else renderQuestion();
  }
  function renderHear() {
    playRoot().innerHTML = shell('<div class="cloze-meta">Listen to the sentence</div><button class="primary cloze-hear" data-hear type="button">▶ Hear sentence</button><br><button data-listen-continue type="button" ' + (heard ? '' : 'disabled') + '>Continue →</button>');
  }
  function options(card) {
    var out = [card.target];
    var extra = uniq((card.caseOptions || []).filter(function (o) { return norm(o) !== norm(card.target); }));
    var pool = extra.length ? extra : deckItems().filter(function (x) { return x.id !== card.id; }).map(function (x) { return x.target; });
    shuffle(pool).some(function (w) { if (out.length === 4) return true; if (!sameLexeme(card.target, w) && out.every(function (x) { return norm(x) !== norm(w); })) out.push(w); return false; });
    if (out.length < 4) {
      var backfill = deckItems().filter(function (x) { return x.id !== card.id; }).map(function (x) { return x.target; });
      shuffle(backfill).some(function (w) { if (out.length === 4) return true; if (out.every(function (x) { return norm(x) !== norm(w); })) out.push(w); return false; });
    }
    return shuffle(out);
  }
  function renderQuestion() {
    var isTranscript = activity === 'listening' && exercise === 'transcript';
    var fullSentence = resolvedSentence(current);
    var answer = isTranscript ? fullSentence : current.target;
    var shown = isTranscript ? transcriptHint(fullSentence) : blank(fullSentence, current.target);
    var opts = options(current);
    var useMultiple = exercise === 'multiple' && !isTranscript && opts.length > 1;
    var html;
    if (exercise === 'input' && !isTranscript) html = '<div class="cloze-sentence">' + sentenceWithInput(fullSentence, current.target) + '</div><div class="cloze-translation">' + esc(current.translation) + '</div>';
    else {
      html = '<div class="cloze-sentence">' + esc(shown) + '</div><div class="cloze-translation">' + esc(current.translation) + '</div>';
      if (isTranscript) html += inputMarkup(answer, false);
    }
    html += postActions();
    if (useMultiple) html += '<div class="cloze-option-grid">' + opts.map(function (o, i) { return '<button class="cloze-option" data-answer="' + esc(o) + '"><span class="cloze-meta">' + (i + 1) + '.</span> ' + esc(o) + '</button>'; }).join('') + '</div>';
    else if (exercise === 'multiple' && !isTranscript) html += '<div class="cloze-meta">Not enough other cards in this deck for multiple choice yet — type the answer instead.</div>' + inputMarkup(answer, false) + '<div class="cloze-result-actions" data-check-row><button data-help type="button">Help</button><button class="primary" data-submit-answer type="button">Check answer</button></div>';
    else html += '<div class="cloze-result-actions" data-check-row><button data-help type="button">Help</button><button class="primary" data-submit-answer type="button">Check answer</button></div>';
    html += '<div class="cloze-result-actions"><button class="cloze-next" data-next style="display:none" type="button">Next →</button></div><div id="cloze-feedback" class="cloze-feedback-slot"></div>';
    playRoot().innerHTML = shell(html);
    if (!useMultiple) { var input = el('cloze-answer-input'); if (input) { input.dataset.answer = answer; input.focus(); } }
  }
  function speak(text, lang) {
    if (!('speechSynthesis' in window)) return;
    try {
      // Chrome garbles/repeats speech if speak() fires in the same tick as
      // cancel() — only cancel when something is actually queued, and give
      // the cancellation a moment to land before queuing the next utterance.
      var needsCancel = speechSynthesis.speaking || speechSynthesis.pending;
      if (needsCancel) speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = lang || 'en';
      setTimeout(function () { speechSynthesis.speak(u); }, needsCancel ? 80 : 0);
    } catch (e) {}
  }
  function finish(ok, message) {
    if (completed) return;
    completed = true; answered++; if (ok) correct++;
    document.querySelectorAll('[data-answer]').forEach(function (b) { b.disabled = true; if (norm(b.dataset.answer) === norm(current.target)) b.classList.add('correct'); });
    var input = el('cloze-answer-input'); if (input) input.disabled = true;
    var checkRow = playRoot().querySelector('[data-check-row]'); if (checkRow) checkRow.style.display = 'none';
    var update = computeMasteryUpdate(current, ok);
    pendingMastery[current.id] = update;
    var f = el('cloze-feedback');
    if (f) { f.className = 'cloze-feedback-banner ' + (ok ? 'cloze-feedback-ok' : 'cloze-feedback-bad'); f.textContent = (message || (ok ? 'Correct' : 'Try again')) + ' · ' + update.mastery + '% mastered'; }
    var n = playRoot().querySelector('[data-next]'); if (n) { n.style.display = ''; setTimeout(function () { n.focus(); }, 0); }
    var post = playRoot().querySelector('[data-post-answer]'); if (post) post.style.display = 'flex';
    speak(resolvedSentence(current), current.lang);
  }
  function choose(btn) { var ok = norm(btn.dataset.answer) === norm(current.target); if (!ok) btn.classList.add('wrong'); finish(ok, ok ? 'Correct' : 'Answer: ' + current.target); }
  function liveLetters(input) {
    var answer = input.dataset.answer || '', value = input.value, html = '';
    for (var i = 0; i < value.length; i++) { var c = value[i], cls = String(c).toLocaleLowerCase() === String(answer[i] || '').toLocaleLowerCase() ? 'cloze-letter-ok' : 'cloze-letter-bad'; html += '<span class="' + cls + '">' + esc(c) + '</span>'; }
    var mirror = el('cloze-input-mirror'); if (mirror) mirror.innerHTML = html;
  }
  function submitInput() {
    if (completed) return;
    var input = el('cloze-answer-input'), answer = input.dataset.answer || '', d = distance(input.value, answer);
    if (d === 0) finish(true, 'Correct');
    else finish(false, d === 1 ? 'Almost — you were off by one character.' : 'Not quite. Answer: ' + answer);
  }
  function removeCard(markKnown) {
    if (!current) return;
    var x = current;
    delete pendingMastery[x.id];
    items = items.filter(function (i) { return i.id !== x.id; });
    queue = queue.filter(function (i) { return i.id !== x.id; });
    if (markKnown) { x.mastery = 100; x.srs = x.srs || initialSrs(); x.srs.state = 'review'; x.srs.reps = Math.max(4, Number(x.srs.reps || 0)); x.srs.dueAt = new Date(Date.now() + 180 * 86400000).toISOString(); items.push(x); }
    save();
    next();
  }
  function markCurrentKnown() {
    if (!current) return;
    delete pendingMastery[current.id];
    current.mastery = 100; current.srs = current.srs || initialSrs(); current.srs.state = 'review';
    current.srs.reps = Math.max(4, Number(current.srs.reps || 0)); current.srs.lastReviewAt = new Date().toISOString();
    current.srs.dueAt = new Date(Date.now() + 180 * 86400000).toISOString();
    save(); next();
  }

  // ── event wiring ──
  document.body.addEventListener('input', function (e) {
    if (e.target.id === 'cloze-answer-input') { resumeTimer(); liveLetters(e.target); }
    if (e.target.id === 'deck-search-input') { deckSearch = e.target.value; renderDeckGrid(); }
  });
  document.body.addEventListener('change', function (e) {
    if (e.target.id === 'deck-lang-filter') { deckLangFilter = e.target.value; renderDeckGrid(); }
    if (e.target.id === 'settings-theme') { setThemeMode(e.target.value); }
    var jsonFileTargets = { 'wiz-json-file': 'wiz-json', 'io-json-file': 'io-json', 'addwiz-json-file': 'addwiz-json' };
    if (jsonFileTargets[e.target.id] && e.target.files && e.target.files[0]) {
      var targetId = jsonFileTargets[e.target.id];
      var reader = new FileReader();
      reader.onload = function () { var box = el(targetId); if (box) box.value = String(reader.result || ''); };
      reader.onerror = function () { status('Could not read that JSON file.'); };
      reader.readAsText(e.target.files[0]);
    }
  });

  document.body.addEventListener('keydown', function (e) {
    if (el('cloze-modal-root').children.length) return;
    if (/^[1-4]$/.test(e.key) || e.key === 'Enter') resumeTimer();
    if (!completed && /^[1-4]$/.test(e.key) && e.target.id !== 'cloze-answer-input') {
      var choices = playRoot().querySelectorAll('[data-answer]'), choice = choices[Number(e.key) - 1];
      if (choice && !choice.disabled) { e.preventDefault(); choice.click(); return; }
    }
    if (e.key !== 'Enter') return;
    if (completed && playRoot().querySelector('[data-next]')) { e.preventDefault(); next(); return; }
    if (e.target.id === 'cloze-answer-input') { e.preventDefault(); submitInput(); }
  });

  document.body.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;

    // ── home toolbar ──
    if (b.hasAttribute('data-new-deck')) { createDeckModal(); return; }
    if (b.id === 'btn-clear-deck-filters') { deckSearch = ''; deckLangFilter = ''; renderHome(); return; }

    // ── settings: theme + export / import ──
    if (b.id === 'btn-settings') { settingsModal(); return; }
    if (b.hasAttribute('data-settings-tab')) { settingsTab = b.getAttribute('data-settings-tab'); settingsModal(); return; }
    if (b.id === 'btn-export-data') { exportAllData(); return; }
    if (b.id === 'btn-import-data') { reviewImportAllData(); return; }
    if (b.id === 'btn-cancel-import') { pendingImportPayload = null; settingsModal(); return; }
    if (b.id === 'btn-confirm-import') { confirmImportAllData(); return; }

    // ── new-deck wizard ──
    if (b.hasAttribute('data-wiz-next')) { wizardNext(b.getAttribute('data-wiz-next')); return; }
    if (b.hasAttribute('data-wiz-back')) { wizardBack(); return; }
    if (b.hasAttribute('data-wiz-mode')) { wizardSetMode(b.getAttribute('data-wiz-mode')); return; }
    if (b.hasAttribute('data-wiz-create')) { createDeckFromWizard(); return; }
    if (b.id === 'btn-copy-prompt') { copyToClipboard(newDeckWizard ? newDeckWizard.prompt : '', el('copy-prompt-status')); return; }
    if (b.hasAttribute('data-show-cloze-schema')) { showClozeImportSchema(); return; }
    if (b.hasAttribute('data-download-cloze-schema')) { downloadJson('cloze-deck-schema.json', clozeImportSchema()); return; }

    // ── manage-deck "Add" wizard ──
    if (b.hasAttribute('data-addwiz-mode')) { addWizardSetMode(b.getAttribute('data-addwiz-mode')); return; }
    if (b.hasAttribute('data-addwiz-back')) { addWizardBack(); return; }
    if (b.hasAttribute('data-addwiz-build-prompt')) { addWizardBuildPrompt(); return; }
    if (b.id === 'btn-copy-addwiz-prompt') { copyToClipboard(addCardsWizard ? addCardsWizard.prompt : '', el('copy-addwiz-prompt-status')); return; }
    if (b.hasAttribute('data-addwiz-next-paste')) { syncAddWizardFields(); addCardsWizard.step = 'generate-paste'; manageDeck(activeDeck); return; }
    if (b.hasAttribute('data-addwiz-create')) { addWizardCreate(); return; }
    if (b.hasAttribute('data-addwiz-add-manual')) { addWizardAddManual(); return; }
    if (b.hasAttribute('data-addwiz-view-sentences')) { manageDeckTab = 'sentences'; addCardsWizard = null; manageDeck(activeDeck); return; }

    // ── manage-deck modal ──
    if (b.dataset.entryDelete) { items = items.filter(function (x) { return x.id !== b.dataset.entryDelete; }); save(); manageDeck(activeDeck); return; }
    if (b.dataset.entryKnown) {
      var card = items.find(function (x) { return x.id === b.dataset.entryKnown; });
      if (card) { card.mastery = 100; card.srs = card.srs || initialSrs(); card.srs.state = 'review'; card.srs.reps = Math.max(4, Number(card.srs.reps || 0)); card.srs.dueAt = new Date(Date.now() + 180 * 86400000).toISOString(); save(); }
      manageDeck(activeDeck); return;
    }
    if (b.hasAttribute('data-prune-duplicates')) {
      var seenT = {}, before = items.length;
      items = items.filter(function (x) { if (x.deckId !== activeDeck) return true; var key = norm(x.target); if (!key) return true; if (seenT[key]) return false; seenT[key] = 1; return true; });
      var removed = before - items.length;
      if (removed) { manageDeckMessage = 'Removed ' + removed + ' duplicate card' + (removed === 1 ? '' : 's') + '.'; save(); }
      manageDeck(activeDeck); return;
    }
    if (b.hasAttribute('data-delete-deck')) { confirmDeckDelete(); return; }
    if (b.hasAttribute('data-confirm-delete-deck')) {
      items = items.filter(function (x) { return x.deckId !== activeDeck; });
      decks = decks.filter(function (d) { return d.id !== activeDeck; });
      activeDeck = null; save(); closeModal(); renderHome(); return;
    }
    if (b.dataset.manageDeck) { saveManageDeckMeta(); manageDeck(b.dataset.manageDeck, true); return; }
    if (b.dataset.manageTab) { saveManageDeckMeta(); manageDeckTab = b.dataset.manageTab; manageDeck(activeDeck); return; }

    // ── generic modal ──
    if (b.hasAttribute('data-modal-close')) {
      saveManageDeckMeta();
      newDeckWizard = null; pendingImportPayload = null;
      closeModal();
      if (!sessionActive) renderHome();
      return;
    }

    // ── deck grid / practice flow ──
    if (b.dataset.deck) { saveManageDeckMeta(); activeDeck = b.dataset.deck; optionsScreen(); return; }
    if (b.closest('[data-activity]')) {
      activity = b.dataset.value;
      b.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
      var transcript = el('cloze-exercise-options').querySelector('[data-value="transcript"]');
      transcript.style.display = activity === 'listening' ? '' : 'none';
      if (activity === 'vocabulary' && exercise === 'transcript') { exercise = 'multiple'; el('cloze-exercise-options').querySelector('[data-value="multiple"]').click(); }
      return;
    }
    if (b.closest('[data-exercise]')) { exercise = b.dataset.value; b.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); }); return; }
    if (b.hasAttribute('data-begin-cloze')) { start(); return; }
    if (b.hasAttribute('data-hear')) { heard = true; speak(current.sentence, current.lang); b.parentNode.querySelector('[data-listen-continue]').disabled = false; return; }
    if (b.hasAttribute('data-listen-continue')) { renderQuestion(); return; }
    if (b.hasAttribute('data-answer')) { choose(b); return; }
    if (b.hasAttribute('data-help')) { var i = el('cloze-answer-input'); i.value = ''; i.placeholder = i.dataset.answer; liveLetters(i); return; }
    if (b.hasAttribute('data-submit-answer')) { submitInput(); return; }
    if (b.hasAttribute('data-next')) { next(); return; }
    if (b.hasAttribute('data-known')) { if (playRoot().contains(b)) markCurrentKnown(); return; }
    if (b.hasAttribute('data-delete-current')) { removeCard(false); return; }
    if (b.hasAttribute('data-cloze-timer')) { toggleTimer(); return; }
    if (b.hasAttribute('data-exit-practice')) { sessionActive = false; discardPendingMastery(); closeModal(); renderHome(); return; }
    if (b.hasAttribute('data-return-home')) { closeModal(); renderHome(); return; }
  });

  window.addEventListener('pagehide', function () { flushElapsed(); });
  setInterval(function () { if (sessionActive) updateTimer(); }, 500);

  themeMode = loadThemeMode();
  applyTheme(themeMode);
  if (window.matchMedia) {
    var systemSchemeQuery = matchMedia('(prefers-color-scheme: light)');
    var onSystemSchemeChange = function () { if (themeMode === 'system') applyTheme('system'); };
    if (systemSchemeQuery.addEventListener) systemSchemeQuery.addEventListener('change', onSystemSchemeChange);
    else if (systemSchemeQuery.addListener) systemSchemeQuery.addListener(onSystemSchemeChange);
  }

  load();
  renderHome();
}());
