const DAY = 86400000;
const MIN_DATE = -62135596800000;
const MAX_DATE = 253402300799999;
const spaces = /[\x09-\x0D\x20\x85\xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g;
const letters = /[A-ZÀ-ÖØ-ÞА-ЯЁŒẞ]/g;
const ordinal = (a, b) => a > b ? 1 : a < b ? -1 : 0;
export const DAYS = [1, 2, 4, 7, 15, 30, 60];
export const emptyLibrary = () => ({ Version: 1, Words: [] });
export const normalize = (value) => (value ?? '').replace(spaces, ' ').replace(/^ | $/g, '');
function fold(text) {
  return normalize(text).normalize('NFC').replace(letters, c => ({ Ё: 'ё', Œ: 'œ', 'ẞ': 'ß' })[c] ?? String.fromCharCode(c.charCodeAt(0) + 32));
}
const kindOf = kind => ['context', 'sentence'].includes(kind) ? kind : 'normal';
export const wordKey = (word) => JSON.stringify([fold(word.Language || 'auto'), kindOf(word.Kind), fold(word.Original), fold(word.Sentence)]);
const date = (timestamp) => `/Date(${timestamp})/`;
function time(value, required = false) {
  if (value == null && !required) return MIN_DATE;
  const match = typeof value === 'string' && /^\/Date\((-?\d{1,16})(?:[+-]\d{4})?\)\/$/.test(value);
  const timestamp = match ? Number(value.slice(6).match(/^-?\d+/)[0]) : NaN;
  if (!Number.isSafeInteger(timestamp) || timestamp < MIN_DATE || timestamp > MAX_DATE) throw new Error('词库包含无效时间。');
  return timestamp;
}
export const due = word => time(word.DueUtc);
export const added = word => time(word.AddedUtc);
export const effective = word => word.UpdatedUtc != null ? time(word.UpdatedUtc) : added(word) !== MIN_DATE ? added(word) : due(word);
const stamp = (word, now) => Math.min(MAX_DATE, Math.max(now, effective(word) + 1));

export function canonicalWord(word) {
  if (!word || !['Id', 'Original', 'Chinese'].every(k => typeof word[k] === 'string' && normalize(word[k]))) throw new Error('词库包含无效词条。');
  if (!['Language', 'Kind', 'Sentence', 'NormalChinese'].every(k => word[k] == null || typeof word[k] === 'string')) throw new Error('词库文本字段无效。');
  const Level = word.Level ?? 0, Reviews = word.Reviews ?? 0;
  if (!Number.isInteger(Level) || Level < 0 || Level > 7 || !Number.isInteger(Reviews) || Reviews < 0 || Reviews > 2147483647) throw new Error('词库复习进度无效。');
  const { Id, Original, Chinese } = word;
  const Kind = kindOf(word.Kind), Language = normalize(word.Language) || 'auto', Sentence = word.Sentence ?? '';
  const result = { Id, Original, Chinese, Kind, Language, Sentence, AddedUtc: date(added(word)), DueUtc: date(due(word)), Level, Reviews };
  if (Kind === 'context' && normalize(word.NormalChinese)) result.NormalChinese = word.NormalChinese;
  if (word.UpdatedUtc != null) result.UpdatedUtc = date(time(word.UpdatedUtc));
  return result;
}
function orderedTombs(tombs) {
  return [...tombs].sort(([a], [b]) => ordinal(a, b)).map(([Key, timestamp]) => ({ Key, Value: date(timestamp) }));
}
function putTomb(tombs, id, timestamp) {
  if (!tombs.has(id) || tombs.get(id) < timestamp) tombs.set(id, timestamp);
}
function collectTombs(library, tombs) {
  if (library.DeletedWords == null) return;
  if (!Array.isArray(library.DeletedWords)) throw new Error('词库删除记录格式无效。');
  for (const tomb of library.DeletedWords) {
    if (!tomb || typeof tomb.Key !== 'string' || !normalize(tomb.Key)) throw new Error('词库包含无效删除记录。');
    putTomb(tombs, tomb.Key, time(tomb.Value, true));
  }
}
function snapshot(words, tombs) {
  const result = { Version: 1, Words: words.sort((a, b) => ordinal(a.Id, b.Id)) };
  if (tombs.size) result.DeletedWords = orderedTombs(tombs);
  return result;
}
export function libraryFrom(data) {
  if (!data || data.Version !== 1 || !Array.isArray(data.Words)) throw new Error('词库格式无效，仅支持 Version 1。');
  const tombs = new Map();
  collectTombs(data, tombs);
  return snapshot(data.Words.map(canonicalWord), tombs);
}
const completeness = word => (word.NormalChinese ? 2 : 0) + (normalize(word.Sentence) ? 1 : 0);
function compare(a, b) {
  const numeric = ordinal(effective(a), effective(b)) || ordinal(completeness(a), completeness(b)) ||
    ordinal(a.Reviews, b.Reviews) || ordinal(a.Level, b.Level) || ordinal(due(a), due(b)) ||
    ordinal(added(a), added(b)) || ordinal(Boolean(a.UpdatedUtc), Boolean(b.UpdatedUtc));
  if (numeric) return numeric;
  for (const field of ['Id', 'Language', 'Kind', 'Original', 'Sentence', 'Chinese', 'NormalChinese']) {
    const order = ordinal(a[field] ?? '', b[field] ?? '');
    if (order) return order;
  }
  return 0;
}
function groupBy(words, key) {
  const groups = new Map();
  for (const word of words) {
    const id = key(word);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(word);
  }
  return [...groups.values()];
}
function ranked(words) { return words.sort((a, b) => compare(b, a)); }
function pick(words) {
  const winner = { ...words[0] };
  if (winner.Kind === 'context' && !winner.NormalChinese) {
    const source = words.find(word => word.Kind === 'context' && word.NormalChinese && wordKey(word) === wordKey(winner));
    if (source) winner.NormalChinese = source.NormalChinese;
  }
  return winner;
}
export function mergeLibraries(local, remote, now = Date.now()) {
  const tombs = new Map();
  collectTombs(local, tombs);
  collectTombs(remote, tombs);
  const live = [...local.Words, ...remote.Words].map(canonicalWord).filter(word => !tombs.has(word.Id) || tombs.get(word.Id) <= effective(word));
  const byId = groupBy(live, word => word.Id).map(words => pick(ranked(words)));
  const result = groupBy(byId, wordKey).map(words => {
    ranked(words);
    for (const duplicate of words.slice(1)) putTomb(tombs, duplicate.Id, stamp(duplicate, now));
    return pick(words);
  });
  for (const [id, when] of tombs) if (when < now - 180 * DAY) tombs.delete(id);
  return snapshot(result, tombs);
}
export const encodeLibrary = (library) => JSON.stringify(libraryFrom(library));

export function newWord(fields, id, now = Date.now()) {
  return canonicalWord({ ...fields, Id: id, Original: normalize(fields.Original), Chinese: fields.Chinese.trim(),
    AddedUtc: date(now), DueUtc: date(now), UpdatedUtc: date(now), Level: 0, Reviews: 0 });
}
export function editWord(word, fields, now = Date.now()) {
  return canonicalWord({ ...word, ...fields, Id: word.Id, UpdatedUtc: date(stamp(word, now)) });
}
export function deleteWord(library, id, now = Date.now()) {
  const word = library.Words.find(item => item.Id === id);
  if (!word) return library;
  const tombs = new Map();
  collectTombs(library, tombs);
  putTomb(tombs, id, stamp(word, now));
  return snapshot(library.Words.filter(item => item.Id !== id), tombs);
}
export function reviewWord(word, known, now = Date.now()) {
  const Level = known ? Math.min(word.Level + 1, DAYS.length) : 0;
  const delay = known ? DAYS[Level - 1] * DAY : 600000;
  return editWord(word, { Level, Reviews: word.Reviews + 1, DueUtc: date(now + delay) }, now);
}
