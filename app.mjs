import { added, deleteWord, due, editWord, emptyLibrary, encodeLibrary, libraryFrom, mergeLibraries, newWord, normalize, reviewWord, wordKey } from './library.mjs';
import { baseUrl, DEFAULT_CONFIG, gistId, LANGUAGES, parseConfig, speechAudio, speechLocale, syncGist, translate, translationRequest } from './cloud.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const scope = new URL('./', location.href).pathname;
const libraryKey = `wordbridge:${scope}:library-v1`;
const settingsKey = `wordbridge:${scope}:settings-v1`;
const defaultKind = { normal: '普通翻译', context: '语境释义', sentence: '整句翻译' };
const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const paths = {
  settings: 'M4 7h16M4 17h16M9 4v6m6 4v6', translate: 'M3 5h12M9 2v3M5 8q4 8 10 9M13 5q-1 9-10 14m13 2 4-11 4 11m-7-3h6',
  library: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.1L12 17.2l-5.6 2.9 1.1-6.1L3 9.6l6.2-.9z',
  review: 'M7 6h14v15H7zM3 17V3h14m-7 8h8m-8 5h5', sync: 'M19.6 9A8 8 0 0 0 6 5.6L3 9m0-5v5h5m-3.6 6A8 8 0 0 0 18 18.4l3-3.4m0 5v-5h-5',
  add: 'M12 5v14M5 12h14', close: 'm6 6 12 12M18 6 6 18',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12',
  copy: 'M8 8h12v12H8zM4 16V4h12', edit: 'm4 20 4-1L20 7l-3-3L5 16zM14 7l3 3', delete: 'M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 9v7m4-7v7'
};
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function mountIcon(host, name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  for (const [key, value] of Object.entries({ d: paths[name], fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(key, value);
  svg.append(path); host.append(svg);
}
function button(text, action, { icon, className, id } = {}) {
  const node = element('button', null, className);
  node.type = 'button';
  if (id) node.id = id;
  if (icon) {
    const holder = element('span'); holder.dataset.icon = icon; mountIcon(holder, icon); node.append(holder);
  }
  node.append(document.createTextNode(text)); node.addEventListener('click', action);
  return node;
}
$$('[data-icon]').forEach(node => mountIcon(node, node.dataset.icon));

let toastTimer;
function toast(message) {
  const banner = $('#app-message');
  banner.textContent = message; banner.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { banner.hidden = true; }, 3300);
}
function showError(id, text = '') { const node = $(id); node.textContent = text; node.hidden = !text; }
const errorText = error => error instanceof TypeError ? '网络连接失败，请联网后重试。' : error.message;
function readConfig() { return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem(settingsKey) || '{}') }; }
function readLibrary() { return libraryFrom(JSON.parse(localStorage.getItem(libraryKey) || '{"Version":1,"Words":[]}')); }
let library = emptyLibrary(), config = { ...DEFAULT_CONFIG };
let libraryError = '';
try { library = readLibrary(); } catch { libraryError = '本机清单无法读取，请在设置中导出原始备份。'; }
try { config = readConfig(); } catch { toast('本机设置无法读取，请重新填写。'); }
function writeConfig(next) { localStorage.setItem(settingsKey, JSON.stringify(next)); config = next; }
function commit(next, schedule = true) {
  const encoded = encodeLibrary(next);
  if (localStorage.getItem(libraryKey) !== encoded) localStorage.setItem(libraryKey, encoded);
  library = next; libraryError = '';
  if (currentPage === 'library') renderLibrary();
  if (currentPage === 'review') renderReview();
  if (schedule) scheduleSync();
}
function latestLibrary() {
  if (libraryError) throw new Error(libraryError);
  return readLibrary();
}
function changeLibrary(transform) { commit(transform(latestLibrary())); }
function saveFavorite(fields) {
  changeLibrary(current => {
    const existing = current.Words.find(word => wordKey(word) === wordKey(fields));
    if (existing && fields.Kind !== 'context') return current;
    const word = existing ? editWord(existing, fields) : newWord(fields, crypto.randomUUID().replaceAll('-', ''));
    return libraryFrom({ ...current, Words: [...current.Words.filter(item => item.Id !== word.Id), word] });
  });
  toast('已加入背诵清单');
}

let currentPage;
const pages = ['translate', 'library', 'review'];
function navigate() {
  $('#app-message').hidden = true;
  const target = location.hash.slice(1);
  currentPage = pages.includes(target) ? target : 'translate';
  for (const page of pages) {
    $(`#${page}`).hidden = page !== currentPage;
    const link = $(`[data-nav="${page}"]`);
    if (page === currentPage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (currentPage === 'library') renderLibrary();
  if (currentPage === 'review') renderReview();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', navigate);
for (const [value, [label]] of Object.entries(LANGUAGES)) {
  for (const select of [$('#language'), $('#editor-form [name=Language]')]) {
    const option = element('option', label); option.value = value; select.append(option);
  }
}
$$('[data-close]').forEach(node => node.addEventListener('click', () => document.getElementById(node.dataset.close).close()));

// Azure playback is unlocked while still handling the tap, before waiting for HTTP.
let audioContext, audioSource, speechRequest;
async function speak(text, language) {
  if (!text) return;
  speechRequest?.abort();
  if (audioSource) { try { audioSource.stop(); } catch { /* Already stopped. */ } audioSource = null; }
  window.speechSynthesis?.cancel();
  if (!config.azureKey || !navigator.onLine) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { toast('此浏览器暂无可用的系统朗读。'); return; }
    const utterance = new window.SpeechSynthesisUtterance(text); utterance.lang = speechLocale(language, text);
    utterance.rate = 1 + config.rate / 100;
    utterance.onerror = event => { if (!['canceled', 'interrupted'].includes(event.error)) toast('系统语音暂时不可用。'); };
    window.speechSynthesis.speak(utterance); return;
  }
  const controller = new AbortController(); speechRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('此浏览器不支持 Azure 音频播放。');
    audioContext ??= new Audio();
    const [, blob] = await Promise.all([audioContext.resume(), speechAudio(config, text, language, controller.signal)]);
    const bytes = await audioContext.decodeAudioData(await blob.arrayBuffer());
    if (controller !== speechRequest || controller.signal.aborted) return;
    const source = audioContext.createBufferSource(); source.buffer = bytes; source.connect(audioContext.destination);
    source.onended = () => { if (audioSource === source) audioSource = null; };
    audioSource = source; source.start();
  } catch (error) {
    if (controller === speechRequest) toast(controller.signal.aborted ? '朗读超时，请重试。' : errorText(error));
  } finally { clearTimeout(timeout); }
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('已复制译文'); }
  catch {
    const selection = window.getSelection(), item = $$('.translation-text').find(node => node.textContent === text);
    if (item && selection) { const range = document.createRange(); range.selectNodeContents(item); selection.removeAllRanges(); selection.addRange(range); }
    toast('已选中译文，可使用系统复制。');
  }
}

let results = {}, requests = new Map(), translationEpoch = 0;
function resetTranslations(onlyContext = false) {
  for (const [mode, controller] of requests) if (!onlyContext || mode !== 'normal') { controller.abort(); requests.delete(mode); }
  if (onlyContext) { delete results.context; delete results.sentence; } else { results = {}; translationEpoch++; }
  renderResults();
}
$('#source').addEventListener('input', () => resetTranslations());
$('#language').addEventListener('change', () => resetTranslations());
$('#sentence').addEventListener('input', () => resetTranslations(true));
const translationLabel = { normal: '普通译文', context: '语境释义', sentence: '整句译文' };
function renderResults() {
  const root = $('#results'); root.replaceChildren();
  $('#translation-progress').textContent = requests.size ? '正在翻译…' : '';
  for (const node of $$('[data-translate]')) node.disabled = requests.has(node.dataset.translate);
  for (const mode of ['normal', 'context', 'sentence']) {
    const item = results[mode]; if (!item) continue;
    const section = element('article', null, 'result'); section.dataset.result = mode;
    section.append(element('h3', translationLabel[mode]));
    if (item.error) { const error = element('p', item.error); error.role = 'alert'; section.append(error); root.append(section); continue; }
    section.append(element('p', item.answer, 'translation-text'));
    const actions = element('div', null, 'button-row');
    const save = button('收藏' + translationLabel[mode], () => {
      try { saveFavorite({ Original: mode === 'sentence' ? item.sentence : item.source, Chinese: item.answer,
        NormalChinese: mode === 'context' ? results.normal.answer : undefined,
        Language: item.language, Kind: mode, Sentence: mode === 'normal' ? '' : item.sentence }); }
      catch (error) { toast(errorText(error)); }
    }, { icon: 'library', className: 'primary' });
    save.disabled = mode === 'context' && !results.normal?.answer;
    const source = mode === 'sentence' ? item.sentence : item.source;
    actions.append(save, button('朗读', () => speak(source, item.language), { icon: 'sound' }), button('复制', () => copyText(item.answer), { icon: 'copy' }));
    section.append(actions);
    if (save.disabled) section.append(element('p', '完成普通翻译后，即可一并收藏原义与语境。', 'muted'));
    root.append(section);
  }
  if (!root.childElementCount) root.append(element('p', requests.size ? '译文正在生成。' : '译文会显示在这里。', 'muted result-empty'));
}
async function runTranslation(mode) {
  const controller = new AbortController();
  const epoch = translationEpoch;
  const source = $('#source').value.trim(), sentence = $('#sentence').value.trim(), language = $('#language').value;
  requests.set(mode, controller); delete results[mode]; renderResults();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const answer = await translate(config, translationRequest(mode, source, sentence, language), controller.signal);
    if (requests.get(mode) === controller && translationEpoch === epoch) results[mode] = { answer, source, sentence, language };
  } catch (error) {
    if (requests.get(mode) === controller && translationEpoch === epoch) results[mode] = { error: controller.signal.aborted ? '翻译超时，请重试。' : errorText(error) };
  } finally {
    clearTimeout(timeout);
    if (requests.get(mode) === controller) {
      requests.delete(mode);
      renderResults();
      const result = $(`[data-result="${mode}"]`);
      if (currentPage === 'translate' && result && matchMedia('(max-width: 719px)').matches) {
        const bounds = result.getBoundingClientRect();
        if (bounds.top < $('.app-header').getBoundingClientRect().bottom || bounds.bottom > $('.nav').getBoundingClientRect().top)
          result.scrollIntoView({ block: 'start' });
      }
    }
  }
}
$$('[data-translate]').forEach(node => node.addEventListener('click', () => runTranslation(node.dataset.translate)));

function meaning(word) {
  if (word.Kind !== 'context') return element('p', word.Chinese, 'word-text');
  const list = element('dl', null, 'meanings');
  const fields = [
    ['文本原义（普通译文）', word.NormalChinese || '旧收藏未保存普通译文，可编辑补充。'],
    ['语境释义', word.Chinese], ['所在句子', word.Sentence || '未保存所在句子']
  ];
  fields.forEach(([label, value], index) => {
    const group = element('div', null, index === 1 ? 'context-meaning' : '');
    group.append(element('dt', label), element('dd', value)); list.append(group);
  });
  return list;
}
const labelWord = word => `${LANGUAGES[word.Language]?.[0] || word.Language} · ${defaultKind[word.Kind]}`;
function renderLibrary() {
  const root = $('#word-list'); root.replaceChildren();
  const query = $('#search').value.trim().toLowerCase(), filter = $('#filter').value, now = Date.now();
  const list = library.Words.filter(word => (filter === 'all' || (filter === 'due' ? due(word) <= now : word.Kind === filter)) &&
    [word.Original, word.NormalChinese, word.Chinese, word.Sentence].some(value => (value || '').toLowerCase().includes(query)));
  list.sort((a, b) => added(b) - added(a));
  $('#library-count').textContent = `${list.length} 个词条`;
  if (!list.length) root.append(element('p', libraryError || (library.Words.length ? '没有匹配的词条。' : '收藏一次翻译，或手动添加第一个词条。'), 'surface empty'));
  const fragment = document.createDocumentFragment();
  for (const word of list) {
    const card = element('article', null, 'surface word-card'); card.dataset.word = word.Id;
    const heading = element('header');
    heading.append(element('h2', word.Original, 'word-text'), element('p', labelWord(word), 'word-meta'),
      element('p', `${due(word) <= now ? '待复习' : dateLabel.format(due(word))} · 第 ${word.Level} 阶段`, 'word-meta'));
    const actions = element('div', null, 'button-row word-tools');
    actions.append(button('朗读', () => speak(word.Original, word.Language), { icon: 'sound' }),
      button('编辑', () => openEditor(word), { icon: 'edit' }), button('删除', () => confirmDelete(word), { icon: 'delete', className: 'quiet' }));
    card.append(heading, meaning(word), actions); fragment.append(card);
  }
  root.append(fragment);
}
$('#search').addEventListener('input', renderLibrary);
$('#filter').addEventListener('change', renderLibrary);
let editingId = null, deletingId = null;
const editor = $('#editor-form');
function editKind() {
  const context = editor.elements.Kind.value === 'context';
  $('#editor-normal').hidden = $('#editor-sentence').hidden = !context;
  $('#editor-meaning-label').textContent = context ? '语境释义' : '中文释义';
}
function openEditor(word) {
  editingId = word?.Id || null;
  editor.reset();
  for (const name of ['Original', 'Language', 'Kind', 'NormalChinese', 'Chinese', 'Sentence']) editor.elements[name].value = word?.[name] ?? (name === 'Language' ? 'auto' : name === 'Kind' ? 'normal' : '');
  if (!editor.elements.Language.value) editor.elements.Language.value = 'auto';
  $('#editor-title').textContent = word ? '编辑词条' : '新增词条';
  editKind(); showError('#editor-error'); $('#editor').showModal();
}
$('#new-word').addEventListener('click', () => openEditor());
editor.elements.Kind.addEventListener('change', editKind);
editor.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const fields = Object.fromEntries(new FormData(editor));
    for (const key of Object.keys(fields)) fields[key] = fields[key].trim();
    fields.Original = normalize(fields.Original);
    if (!fields.Original || !fields.Chinese) throw new Error('请填写原文和中文释义。');
    if (fields.Kind === 'context' && !fields.Sentence && !editingId) throw new Error('请输入所在句子。');
    if (fields.Kind !== 'context') { fields.NormalChinese = ''; fields.Sentence = fields.Kind === 'sentence' ? fields.Original : ''; }
    changeLibrary(current => {
      const word = current.Words.find(item => item.Id === editingId);
      if (editingId && !word) throw new Error('此词条已同步删除。');
      if (current.Words.some(item => item.Id !== editingId && wordKey(item) === wordKey(fields))) throw new Error('相同词句已在清单中。');
      const next = word ? editWord(word, fields) : newWord(fields, crypto.randomUUID().replaceAll('-', ''));
      return libraryFrom({ ...current, Words: [...current.Words.filter(item => item.Id !== next.Id), next] });
    });
    $('#editor').close(); toast('词条已保存');
  } catch (error) { showError('#editor-error', errorText(error)); }
});
function confirmDelete(word) { deletingId = word.Id; $('#confirm-word').textContent = word.Original; $('#confirm').returnValue = ''; $('#confirm').showModal(); }
$('#confirm').addEventListener('close', () => {
  if ($('#confirm').returnValue !== 'delete') return;
  try { changeLibrary(current => deleteWord(current, deletingId)); toast('词条已删除'); }
  catch (error) { toast(errorText(error)); }
});

let currentCard = '', revealed = false, ahead = null, finished = 0, swipe;
function reviewList() { const now = Date.now(); return library.Words.filter(word => due(word) <= now).sort((a, b) => due(a) - due(b)); }
function renderReview() {
  const available = reviewList(); $('#due-count').textContent = `${available.length} 张待复习`;
  const cards = ahead ? ahead.map(id => library.Words.find(word => word.Id === id)).filter(Boolean) : available;
  const word = cards.find(item => item.Id === currentCard) || cards[0];
  if (currentCard !== word?.Id) { currentCard = word?.Id || ''; revealed = false; }
  const root = $('#review-area'); root.replaceChildren();
  if (!word) {
    const panel = element('div', null, 'surface empty');
    panel.append(element('h2', library.Words.length ? (ahead || finished ? '本轮复习完成' : '现在没有到期词条') : '还没有复习卡片'));
    if (finished) panel.append(element('p', `本次完成 ${finished} 张。`, 'muted'));
    const actions = element('div', null, 'button-row');
    if (library.Words.length) actions.append(button('提前练习全部词条', () => { ahead = library.Words.map(item => item.Id); finished = 0; renderReview(); }, { className: 'primary' }));
    else actions.append(button('去背诵清单', () => { location.hash = 'library'; }, { className: 'primary' }));
    panel.append(actions); root.append(panel); return;
  }
  const card = element('article', null, 'surface review-card');
  const top = element('div', null, 'review-top');
  top.append(element('p', `${labelWord(word)} · 第 ${word.Level} 阶段 · ${word.Reviews} 次复习`, 'word-meta'), button('朗读', () => speak(word.Original, word.Language), { icon: 'sound' }));
  const toggle = () => { revealed = !revealed; renderReview(); $('#reveal')?.focus({ preventScroll: true }); };
  const front = button('', toggle, { className: 'review-original quiet' });
  front.append(element('span', word.Original)); front.setAttribute('aria-expanded', String(revealed)); front.setAttribute('aria-controls', 'review-answer');
  const answer = element('div', null, 'review-back'); answer.id = 'review-answer'; answer.hidden = !revealed; answer.append(meaning(word));
  const reveal = button(revealed ? '收起答案' : '显示答案', toggle, { id: 'reveal' });
  reveal.setAttribute('aria-expanded', String(revealed)); reveal.setAttribute('aria-controls', 'review-answer');
  card.append(top, front, answer, reveal);
  card.addEventListener('touchstart', event => { if (event.touches.length === 1) swipe = [event.touches[0].clientX, event.touches[0].clientY]; }, { passive: true });
  card.addEventListener('touchend', event => {
    const touch = event.changedTouches[0]; if (!swipe || !touch) return;
    const dx = touch.clientX - swipe[0], dy = touch.clientY - swipe[1]; swipe = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (revealed) grade(dx > 0); else toggle(); }
  }, { passive: true });
  card.addEventListener('touchcancel', () => { swipe = null; });
  const actions = element('div', null, 'review-actions');
  const again = button('再记一次', () => grade(false)), known = button('记住了', () => grade(true), { className: 'primary' });
  again.disabled = known.disabled = !revealed; actions.append(again, known);
  root.append(card, actions, element('p', revealed ? '左滑或 ← 再记一次 · 右滑或 → 记住了' : '轻点原文查看答案，也可按空格键', 'muted review-key'));
}
function grade(known) {
  if (!revealed || !currentCard) return;
  const id = currentCard; const previousAhead = ahead;
  revealed = false; currentCard = '';
  if (ahead) ahead = ahead.filter(value => value !== id);
  try {
    changeLibrary(current => {
      if (!current.Words.some(word => word.Id === id)) throw new Error('此词条已同步删除。');
      return libraryFrom({ ...current, Words: current.Words.map(word => word.Id === id ? reviewWord(word, known) : word) });
    });
    finished++; renderReview();
  } catch (error) { ahead = previousAhead; renderReview(); toast(errorText(error)); }
}
document.addEventListener('keydown', event => {
  if (currentPage !== 'review' || !currentCard || $('dialog[open]') || event.target.closest('input,textarea,select,button,a,[contenteditable]') && event.key === ' ' || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === ' ' && !revealed) { event.preventDefault(); revealed = true; renderReview(); }
  if (revealed && ['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); grade(event.key === 'ArrowRight'); }
});

let syncTimer, activeSync, syncQueued = false, syncMessage = '';
function connectionLabel() {
  if (!navigator.onLine) return '离线 · 使用本机清单';
  if (syncMessage) return syncMessage;
  if (config.lastSync) return `最近同步 ${dateLabel.format(config.lastSync)}`;
  return config.gistId && config.githubToken ? '等待同步' : '尚未配置云同步';
}
function renderSync() {
  const label = connectionLabel();
  $('#sync-status').textContent = $('#settings-sync').textContent = label;
  $('#network').hidden = navigator.onLine;
  for (const id of ['#sync-now', '#connect', '#create-gist']) $(id).disabled = Boolean(activeSync);
}
function scheduleSync(delay = 800) {
  clearTimeout(syncTimer);
  if (!config.gistId || !config.githubToken || !navigator.onLine || libraryError) return;
  if (activeSync) { syncQueued = true; return; }
  syncTimer = setTimeout(() => performSync(false), delay);
}
async function performSync(allowCreate) {
  if (activeSync) { syncQueued = true; return; }
  if (!config.githubToken || (!config.gistId && !allowCreate)) { syncMessage = '请填写 GitHub Token 和 Gist ID，或创建云端词库。'; renderSync(); return; }
  if (!navigator.onLine) { renderSync(); return; }
  if (libraryError) { syncMessage = libraryError; renderSync(); return; }
  clearTimeout(syncTimer);
  const controller = new AbortController(); activeSync = controller;
  const token = config.githubToken;
  let id = config.gistId;
  function verify() {
    const latest = readConfig();
    if (controller.signal.aborted || latest.gistId !== id || latest.githubToken !== token) throw new Error('同步设置已更改或连接超时。');
    return latest;
  }
  const timeout = setTimeout(() => controller.abort(), 45000);
  syncMessage = '正在同步…'; renderSync();
  try {
    await syncGist({ id, token, signal: controller.signal, created: createdId => {
      writeConfig({ ...verify(), gistId: createdId }); id = createdId;
      $('#settings-form').elements.gistId.value = id;
    }, mergeLocal: remote => {
      verify(); const merged = mergeLibraries(latestLibrary(), remote); commit(merged, false); return merged;
    } });
    writeConfig({ ...verify(), lastSync: Date.now() }); syncMessage = '';
  } catch (error) {
    syncMessage = `同步失败 · ${controller.signal.aborted ? '连接超时。' : errorText(error)} 本机词库已保留。`;
  } finally {
    clearTimeout(timeout); activeSync = null; renderSync();
    if (syncQueued) { syncQueued = false; scheduleSync(); }
  }
}
const settingsForm = $('#settings-form');
const configFields = ['baseUrl', 'qwenKey', 'azureKey', 'azureRegion', 'voice', 'rate', 'githubToken', 'gistId'];
function showRate() { $('#rate-value').textContent = `${settingsForm.elements.rate.value}%`; }
function populateSettings() { for (const key of configFields) settingsForm.elements[key].value = config[key]; showRate(); }
function openSettings() { populateSettings(); showError('#settings-error'); renderSync(); $('#settings').showModal(); }
$('[data-open=settings]').addEventListener('click', openSettings);
$('#rate').addEventListener('input', showRate);
function saveSettings() {
  const stored = readConfig(), next = { ...stored };
  for (const key of configFields) next[key] = settingsForm.elements[key].value.trim();
  next.baseUrl = baseUrl(next.baseUrl); next.gistId = gistId(next.gistId);
  next.azureRegion = next.azureRegion.toLowerCase() || DEFAULT_CONFIG.azureRegion;
  if (!/^[a-z0-9-]{2,40}$/.test(next.azureRegion) || next.voice && !/^[a-zA-Z0-9-]{5,90}$/.test(next.voice)) throw new Error('请检查 Azure 区域与声音名称。');
  if ([next.githubToken, next.qwenKey, next.azureKey].some(value => /[\r\n]/.test(value) || value.length > 500)) throw new Error('请检查密钥格式。');
  next.rate = Number(next.rate);
  if (stored.gistId !== next.gistId) next.lastSync = null;
  writeConfig(next); syncMessage = ''; showError('#settings-error'); renderSync();
}
settingsForm.addEventListener('submit', event => {
  event.preventDefault();
  try { saveSettings(); $('#settings').close(); toast('设置已保存'); scheduleSync(80); }
  catch (error) { showError('#settings-error', errorText(error)); }
});
$('#sync-now').addEventListener('click', () => { if (!config.gistId || !config.githubToken) openSettings(); else performSync(false); });
for (const [id, create] of [['#connect', false], ['#create-gist', true]]) $(id).addEventListener('click', () => {
  try {
    if (create && gistId(settingsForm.elements.gistId.value)) throw new Error('已有 Gist ID，请使用“测试连接并立即同步”。创建新词库时请先清空该字段。');
    saveSettings(); performSync(create);
  } catch (error) { showError('#settings-error', errorText(error)); }
});
$('#paste-config').addEventListener('click', async () => {
  $('#config-text').value = ''; showError('#config-error'); $('#config-dialog').showModal();
  try { const text = await navigator.clipboard.readText(); if ($('#config-dialog').open && !$('#config-text').value) $('#config-text').value = text; }
  catch { /* Safari may require pasting into the visible field. */ }
});
$('#config-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const imported = parseConfig($('#config-text').value);
    if (imported.baseUrl != null) imported.baseUrl = baseUrl(imported.baseUrl);
    if (imported.gistId != null) imported.gistId = gistId(imported.gistId);
    for (const key of Object.keys(imported)) settingsForm.elements[key].value = imported[key];
    showRate(); $('#config-text').value = ''; $('#config-dialog').close();
  } catch (error) { showError('#config-error', errorText(error)); }
});
$('#export').addEventListener('click', () => {
  try {
    const content = libraryError ? localStorage.getItem(libraryKey) : encodeLibrary(latestLibrary());
    const url = URL.createObjectURL(new Blob([content || ''], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'wordbridge-words.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) { showError('#settings-error', errorText(error)); }
});
$('#import').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = ''; if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('备份文件超过 8 MB。');
    const restored = libraryFrom(JSON.parse(await file.text()));
    commit(mergeLibraries(libraryError ? emptyLibrary() : latestLibrary(), restored));
    showError('#settings-error'); $('#settings').close(); toast('备份已合并到本机清单');
  } catch (error) { showError('#settings-error', '导入失败 · ' + errorText(error)); }
});
window.addEventListener('storage', event => {
  try {
    if (event.key === libraryKey) { library = readLibrary(); libraryError = ''; if (currentPage === 'library') renderLibrary(); if (currentPage === 'review') renderReview(); }
    if (event.key === settingsKey) { config = readConfig(); syncMessage = ''; renderSync(); }
  } catch { toast('无法读取本机更新，现有页面内容已保留。'); }
});
window.addEventListener('online', () => { renderSync(); scheduleSync(80); });
window.addEventListener('offline', renderSync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderSync(); scheduleSync(80); } });
setInterval(() => { if (!document.hidden) { scheduleSync(); if (currentPage === 'review' && !currentCard) renderReview(); } }, 180000);
navigate(); renderSync(); scheduleSync(150);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => toast('离线安装暂不可用，请检查网页部署。'));
