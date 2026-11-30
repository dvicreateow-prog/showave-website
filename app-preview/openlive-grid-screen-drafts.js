/* Local, optimistic drafts for Grid Tool screen properties. No persistence or app mutations. */
(function (root) {
  'use strict';

  function invalid(message) {
    const error = new TypeError(message);
    error.code = 'invalid_screen_draft';
    return error;
  }

  function jsonClone(value) {
    try {
      const text = JSON.stringify(value);
      if (text === undefined) throw invalid('A screen draft must contain JSON values.');
      return JSON.parse(text);
    } catch (error) {
      if (error && error.code === 'invalid_screen_draft') throw error;
      throw invalid('A screen draft must contain JSON values.');
    }
  }

  function fingerprint(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(fingerprint).join(',') + ']';
    return '{' + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ':' + fingerprint(value[key]);
    }).join(',') + '}';
  }

  function key(value, label) {
    if (typeof value !== 'string' || !value.trim()) {
      throw invalid(label + ' must be a non-empty string.');
    }
    return value;
  }

  function create(options) {
    if (!options || typeof options.normalize !== 'function') {
      throw invalid('Screen drafts require a normalize function.');
    }
    const normalize = options.normalize;
    const layouts = new Map();

    function normalized(zone) {
      if (!zone || typeof zone !== 'object' || Array.isArray(zone)) {
        throw invalid('A screen draft must be a screen object.');
      }
      // The application normalizer may modify its argument; never pass it a caller's object.
      const result = jsonClone(normalize(jsonClone(zone)));
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw invalid('The screen normalizer must return a screen object.');
      }
      key(result.id, 'Screen ID');
      return result;
    }

    function find(layoutId, screenId) {
      key(layoutId, 'Layout ID');
      key(screenId, 'Screen ID');
      const layout = layouts.get(layoutId);
      return layout ? layout.get(screenId) || null : null;
    }

    function view(draft) {
      return draft ? {
        base: jsonClone(draft.base),
        value: jsonClone(draft.value),
        dirty: draft.baseFingerprint !== fingerprint(draft.value)
      } : null;
    }

    function discard(layoutId, screenId) {
      key(layoutId, 'Layout ID');
      key(screenId, 'Screen ID');
      const layout = layouts.get(layoutId);
      if (!layout) return false;
      const removed = layout.delete(screenId);
      if (!layout.size) layouts.delete(layoutId);
      return removed;
    }

    return Object.freeze({
      get: function (layoutId, screenId) {
        return view(find(layoutId, screenId));
      },

      edit: function (layoutId, baseZone, nextZone) {
        key(layoutId, 'Layout ID');
        // Normalize both candidates before changing any draft, so an invalid edit is atomic.
        const base = normalized(baseZone);
        const value = normalized(nextZone);
        if (base.id !== value.id) throw invalid('A screen edit must keep the same screen ID.');
        let layout = layouts.get(layoutId);
        if (!layout) {
          layout = new Map();
          layouts.set(layoutId, layout);
        }
        let draft = layout.get(base.id);
        if (!draft) {
          draft = { base: base, baseFingerprint: fingerprint(base), value: value };
          layout.set(base.id, draft);
        } else {
          // Keep the original base even if callers pass a newer snapshot while typing.
          draft.value = value;
        }
        return view(draft);
      },

      prepare: function (layoutId, screenId, currentZone) {
        const draft = find(layoutId, screenId);
        if (!draft) return null;
        let current = null;
        try {
          if (currentZone != null) current = normalized(currentZone);
        } catch (error) {
          // An unrecognizable current screen cannot safely be overwritten by an old draft.
        }
        if (!current || current.id !== screenId || fingerprint(current) !== draft.baseFingerprint) {
          const error = new Error('This screen changed or was removed outside this editor. Cancel the draft and reopen the screen before saving.');
          error.code = 'screen_draft_conflict';
          throw error;
        }
        // Preparing is deliberately non-destructive: accept only after the app commit succeeds.
        return jsonClone(draft.value);
      },

      accept: discard,
      cancel: discard
    });
  }

  root.OpenLiveGridScreenDrafts = Object.freeze({ create: create });
})(typeof window !== 'undefined' ? window : globalThis);
