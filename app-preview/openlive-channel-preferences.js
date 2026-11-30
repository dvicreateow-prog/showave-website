/* Durable channel defaults are carried by saved destination rows. This module
   only transforms data: it never writes storage, modifies a Show, or contacts
   a platform. Broadcast chooses explicit edit boundaries for capture. */
window.OpenLiveChannelPreferences = (() => {
'use strict';

const FIELDS = Object.freeze(['title', 'description', 'privacy']);
const own = (value, key) => !!value && Object.prototype.hasOwnProperty.call(value, key);
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const put = (target, key, value) => Object.defineProperty(target, key, {
  value, enumerable:true, writable:true, configurable:true
});
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_.:@-]{1,160}$/.test(value)
  ? value : Number.isSafeInteger(value) && value >= 0 ? String(value) : '';
const selectedFields = fields => FIELDS.filter(field => Array.isArray(fields) && fields.includes(field));

function details(value) {
  const source = object(value), out = {};
  for (const [field, limit, controls] of [
    ['title', 140, /[\u0000-\u001f\u007f]/g],
    ['description', 5000, /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g]
  ]) {
    if (own(source, field) && typeof source[field] === 'string')
      out[field] = Array.from(source[field].replace(controls, '')).slice(0, limit).join('');
  }
  if (own(source, 'privacy') && ['', 'public', 'unlisted', 'private'].includes(source.privacy))
    out.privacy = source.privacy;
  return out;
}

function identity(row) {
  if (!row || row.transport !== 'ST_HELPER_RTMP') return null;
  const accountId = identifier(row.accountId), channelId = identifier(row.channelId);
  if (!accountId || !channelId) return null;
  const provider = typeof row.provider === 'string' && /^[a-z0-9_-]{1,40}$/.test(row.provider)
    ? row.provider : '';
  const platformId = typeof row.platformId === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(row.platformId)
    ? row.platformId : Number.isSafeInteger(row.platformId) ? String(row.platformId) : '';
  return { key:accountId + '\n' + channelId, provider, platformId, channelId };
}

const sameIdentity = (left, right) => left && right && left.provider === right.provider &&
  left.platformId === right.platformId && left.channelId === right.channelId;
const baseline = (id, values) => ({ provider:id.provider, platformId:id.platformId,
  channelId:id.channelId, values:details(values) });

/* Only a field still equal to its previous saved value is owned by restoration.
   A different local value belongs to the operator and survives a peer refresh.
   Global Show fields are deliberately untouched, including on a fresh launch. */
function restore(infoDoc, rows) {
  const doc = copy(object(infoDoc)), overrides = object(doc.channelDetails);
  const remembered = object(doc.rememberedChannelDetails), incoming = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = identity(row);
    if (!id || incoming.has(id.key)) continue;
    incoming.set(id.key, { id, values:details(own(row, 'streamDetails') ? row.streamDetails : null) });
  }
  const nextRemembered = {};
  for (const key of new Set([...Object.keys(remembered), ...incoming.keys()])) {
    const old = own(remembered, key) ? object(remembered[key]) : {};
    const previous = details(old.values), current = own(overrides, key) ? object(overrides[key]) : {};
    const next = Object.assign({}, current), entry = incoming.get(key);
    const values = entry ? entry.values : {};
    const compatible = entry && sameIdentity(old, entry.id);
    FIELDS.forEach(field => {
      const wasRemembered = own(previous, field) && own(current, field) && current[field] === previous[field];
      // A removed preference/route must not leave its old hydrated override.
      if (wasRemembered && (!entry || !compatible || !own(values, field))) delete next[field];
      if (entry && own(values, field) && (!own(next, field) || compatible && wasRemembered))
        next[field] = values[field];
    });
    if (Object.keys(next).length) put(overrides, key, next);
    else delete overrides[key];
    if (entry && Object.keys(values).length) put(nextRemembered, key, baseline(entry.id, values));
  }
  doc.channelDetails = overrides;
  doc.rememberedChannelDetails = nextRemembered;
  return doc;
}

/* Capture raw explicit values only. Absence may inherit an explicitly present
   common value; empty strings are choices, not missing values. No fallback
   title or provider visibility default is manufactured here. */
function capture(infoDoc, rows, fields = FIELDS) {
  const doc = object(infoDoc), overrides = object(doc.channelDetails);
  const requested = selectedFields(fields);
  return (Array.isArray(rows) ? rows : []).map(row => {
    const next = copy(row), id = identity(row);
    if (!id || !requested.length) return next;
    const local = own(overrides, id.key) ? object(overrides[id.key]) : {};
    const values = details(own(row, 'streamDetails') ? row.streamDetails : null);
    requested.forEach(field => {
      const source = own(local, field) ? local : doc;
      const supplied = details(own(source, field) ? { [field]:source[field] } : null);
      if (own(supplied, field)) values[field] = supplied[field];
    });
    next.streamDetails = values;
    return next;
  });
}

/* Called after capture is queued successfully. Mark just those edited fields
   so a rejected stale save can adopt the helper's newer values on refresh. */
function acknowledge(infoDoc, rows, fields = FIELDS) {
  const doc = copy(object(infoDoc)), remembered = object(doc.rememberedChannelDetails);
  const requested = selectedFields(fields);
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = identity(row);
    if (!id || !requested.length) continue;
    const old = own(remembered, id.key) ? object(remembered[id.key]) : {};
    const values = sameIdentity(old, id) ? details(old.values) : {};
    const captured = details(own(row, 'streamDetails') ? row.streamDetails : null);
    requested.forEach(field => {
      if (own(captured, field)) values[field] = captured[field];
      else delete values[field];
    });
    if (Object.keys(values).length) put(remembered, id.key, baseline(id, values));
    else delete remembered[id.key];
  }
  doc.rememberedChannelDetails = remembered;
  return doc;
}

return Object.freeze({ FIELDS, restore, capture, acknowledge });
})();
