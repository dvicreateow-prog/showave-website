/* ===========================================================================
   openlive-speech-tool.js — the Text to Speech tool in Encode > Tools
   (showave-speech-tool-2026-11-17).

   A script becomes a spoken voice, as a WAV. Two engines, and the panel says
   which one is in use and what each can and cannot do:

     Windows voices   the voices installed on this PC. Offline, nothing leaves
                      the computer. They read plainly: only pauses, speed and
                      pitch can be directed. Reactions such as <sigh> are left
                      out and the status line says how many were.
     Google voices    Gemini text-to-speech with the person's OWN Google AI
                      Studio key: directed delivery, vocal reactions, two-voice
                      dialogue and the voice library. The script is sent to
                      Google; the panel says so before anything is sent.

   The sound is held in memory by this page. Nothing is written to disk until
   the person presses Download.

   Publishes window.ShowaveSpeechTool.open(host). Classic script, no libraries.
   =========================================================================== */
window.ShowaveSpeechTool = (() => {
  'use strict';

  /* Google's 30 studio voices and the one-word character Google publishes for each. */
  const STUDIO = [['Zephyr','Bright'],['Puck','Upbeat'],['Charon','Informative'],['Kore','Firm'],['Fenrir','Excitable'],
    ['Leda','Youthful'],['Orus','Firm'],['Aoede','Breezy'],['Callirrhoe','Easy-going'],['Autonoe','Bright'],
    ['Enceladus','Breathy'],['Iapetus','Clear'],['Umbriel','Easy-going'],['Algieba','Smooth'],['Despina','Smooth'],
    ['Erinome','Clear'],['Algenib','Gravelly'],['Rasalgethi','Informative'],['Laomedeia','Upbeat'],['Achernar','Soft'],
    ['Alnilam','Firm'],['Schedar','Even'],['Gacrux','Mature'],['Pulcherrima','Forward'],['Achird','Friendly'],
    ['Zubenelgenubi','Casual'],['Vindemiatrix','Gentle'],['Sadachbia','Lively'],['Sadaltager','Knowledgeable'],['Sulafat','Warm']];

  /* Characters: a voice plus a delivery, ready to use. With Windows voices only the pace applies. */
  const CHARACTERS = [
    { id:'storyteller', name:'Storyteller', line:'Warm and unhurried', voice:'Sulafat', rate:0.9,
      style:'a warm storyteller, unhurried, with a smile in the voice',
      sample:'Long before the first page was turned, this story was already waiting to be told.' },
    { id:'mc', name:'Master of ceremonies', line:'Bright welcome', voice:'Puck', rate:1,
      style:'a confident master of ceremonies welcoming a full hall, bright and clear',
      sample:'Distinguished guests, ladies and gentlemen, welcome. Please take your seats. We are about to begin.' },
    { id:'news', name:'Newsreader', line:'Clear and even', voice:'Charon', rate:1,
      style:'a measured newsreader, clear, even and exact',
      sample:'Good evening. Here are the headlines from today\'s ceremony.' },
    { id:'calm', name:'Calm guide', line:'Soft and slow', voice:'Achernar', rate:0.85,
      style:'soft, slow and soothing, with gentle pauses',
      sample:'Take a slow breath in. <short pause> And let it go. There is nowhere else you need to be.' },
    { id:'arena', name:'Arena announcer', line:'Big energy', voice:'Fenrir', rate:1.05,
      style:'a booming arena announcer, big energy, building the excitement',
      sample:'Make some noise! The moment you have been waiting for is finally here!' },
    { id:'radio', name:'Late-night radio', line:'Smooth and low', voice:'Algieba', rate:0.95,
      style:'a smooth late-night radio host, low, velvety and relaxed',
      sample:'It is just after midnight, and you are in good company. Stay a while.' },
    { id:'documentary', name:'Documentary', line:'Deep and steady', voice:'Gacrux', rate:0.95,
      style:'a documentary narrator, deep, steady and thoughtful',
      sample:'For forty years, this institution has shaped the lives of everyone who passed through its gates.' },
    { id:'children', name:'Children\'s reader', line:'Playful wonder', voice:'Leda', rate:0.95,
      style:'playful and bright, reading to young children with wonder',
      sample:'And what do you think was hiding behind the big red door? <gasp> A very small, very sleepy dragon!' }
  ];

  const REACTIONS = ['short pause', 'long pause', 'breath', 'sigh', 'laugh', 'chuckle', 'gasp', 'cough', 'whispers'];
  const KEY_PAGE = 'https://aistudio.google.com/apikey';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));

  /* Kept for this window only, so leaving the tool and coming back does not lose the script. */
  const memory = { engine:'', script:'', style:'', voice:{ windows:'', google:'Kore' }, second:{ windows:'', google:'Puck' },
    two:false, rate:1, pitch:'medium', model:'', character:'', library:[] };

  function open(host) {
    const panel = host.panel, save = host.save;
    let info = null, busy = false, sound = null, url = '', token = 0, closed = false;

    panel.innerHTML = `${host.intro || ''}
      <div class="spk" id="spk">
        <div class="spk-engines" role="radiogroup" aria-label="Voice engine">
          <label class="spk-engine"><input type="radio" name="spkEngine" value="windows"><span><b>Windows voices</b><i>Offline. Reads plainly.</i></span></label>
          <label class="spk-engine"><input type="radio" name="spkEngine" value="google"><span><b>Google voices</b><i>Online, with your own key.</i></span></label>
        </div>
        <div class="spk-note" id="spkEngineNote"></div>

        <div class="spk-key" id="spkKey" hidden></div>

        <div class="spk-label" id="spkCharLabel">Characters</div>
        <div class="spk-chars" id="spkChars" role="group" aria-labelledby="spkCharLabel">${CHARACTERS.map(c => `
          <button type="button" class="spk-char" data-char="${c.id}" aria-pressed="false">
            <b>${esc(c.name)}</b><span>${esc(c.line)}</span></button>`).join('')}</div>

        <div class="spk-row"><label for="spkVoice">Voice</label><select id="spkVoice"></select></div>
        <div class="spk-row" id="spkFindRow" hidden><label for="spkFind">More voices</label>
          <span class="spk-inline"><input type="text" id="spkFind" placeholder="warm, British, narrator…" autocomplete="off">
          <button type="button" class="tb-btn" id="spkFindGo">Search</button></span></div>
        <div class="spk-row" id="spkStyleRow"><label for="spkStyle">Delivery</label>
          <input type="text" id="spkStyle" placeholder="smooth and unhurried" autocomplete="off" maxlength="400"></div>
        <div class="spk-row" id="spkModelRow" hidden><label for="spkModel">Quality</label><select id="spkModel"></select></div>
        <div class="spk-row" id="spkRateRow"><label for="spkRate">Speed</label>
          <span class="spk-inline"><input type="range" id="spkRate" min="0.6" max="1.5" step="0.05" value="1">
          <output id="spkRateOut" for="spkRate">1.00×</output></span></div>
        <div class="spk-row" id="spkPitchRow"><label for="spkPitch">Pitch</label>
          <select id="spkPitch"><option value="low">Low</option><option value="medium" selected>Normal</option><option value="high">High</option></select></div>

        <label class="spk-check"><input type="checkbox" id="spkTwo"> Two voices (a dialogue)</label>
        <div class="spk-row" id="spkSecondRow" hidden><label for="spkSecond">Second voice</label><select id="spkSecond"></select></div>
        <div class="spk-note" id="spkTwoNote" hidden>Start each line with the speaker's name and a colon, for example
          <code>Anna: Welcome back.</code> The first name takes the first voice, the second name the second voice.</div>

        <label class="spk-label" for="spkScript">Script</label>
        <textarea id="spkScript" rows="7" spellcheck="true" placeholder="Write what the voice should say."></textarea>
        <div class="spk-tags" role="group" aria-label="Add a pause or a reaction at the cursor">${REACTIONS.map(r =>
          `<button type="button" class="spk-tag" data-tag="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <div class="spk-note" id="spkTagNote"></div>

        <div class="olt-actions">
          <button class="tb-btn on" id="spkGo" type="button">Generate</button>
          <button class="tb-btn" id="spkSave" type="button" disabled>Download WAV</button>
          <span class="spk-count" id="spkCount"></span>
        </div>
        <audio id="spkAudio" class="spk-audio" controls hidden></audio>
        <div class="hint olt-status" id="spkStatus" aria-live="polite" aria-atomic="true"></div>
      </div>`;

    const $ = id => panel.querySelector('#' + id);
    const statusEl = $('spkStatus');
    const say = (message, state) => host.setStatus ? host.setStatus(statusEl, message, state)
      : (statusEl.textContent = message, state ? statusEl.dataset.state = state : delete statusEl.dataset.state);
    const engine = () => (panel.querySelector('input[name="spkEngine"]:checked') || {}).value || 'windows';
    const script = $('spkScript'), voice = $('spkVoice'), second = $('spkSecond'), style = $('spkStyle');
    const audio = $('spkAudio'), go = $('spkGo'), saveBtn = $('spkSave');

    const drop = () => {
      audio.pause(); audio.removeAttribute('src'); audio.hidden = true;
      if (url) URL.revokeObjectURL(url);
      url = ''; sound = null; saveBtn.disabled = true;
    };
    const stop = () => { closed = true; token += 1; drop(); };
    if (host.hold) host.hold({ stop });

    const api = async (path, body) => {
      const response = await fetch('/api/speech/' + path, body === undefined ? { cache:'no-store' }
        : { method:'POST', cache:'no-store', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
      return response;
    };
    const problem = async response => {
      try { return (await response.json()).error || ('The speech service answered ' + response.status + '.'); }
      catch (e) { return response.status === 404
        ? 'This SHOWAVE is still running its earlier server. Close SHOWAVE and start it again to use Text to Speech.'
        : 'The speech service answered ' + response.status + '.'; }
    };

    function voiceOptions(which) {
      const eng = engine(), wanted = memory[which === second ? 'second' : 'voice'][eng];
      let html = '';
      if (eng === 'windows') {
        const list = info ? info.windows.voices : [];
        html = list.length ? list.map(v => `<option value="${esc(v.id)}">${esc(v.name)}${v.language ? ' · ' + esc(v.language) : ''}</option>`).join('')
          : '<option value="">No Windows voice found</option>';
      } else {
        html = `<optgroup label="Studio voices">${STUDIO.map(([n, d]) => `<option value="${n}">${n} · ${d}</option>`).join('')}</optgroup>`;
        if (memory.library.length) html += `<optgroup label="Voice library">${memory.library.map(v =>
          `<option value="${esc(v.id)}">${esc(v.name)}${[v.accent || v.language, v.gender].filter(Boolean).length ? ' · ' + esc([v.accent || v.language, v.gender].filter(Boolean).join(', ')) : ''}</option>`).join('')}</optgroup>`;
      }
      which.innerHTML = html;
      if (wanted && [...which.options].some(o => o.value === wanted)) which.value = wanted;
      else if (which === second && which.options.length > 1) which.selectedIndex = 1;
      memory[which === second ? 'second' : 'voice'][eng] = which.value;
    }

    function keyArea() {
      const box = $('spkKey'), eng = engine(), g = info && info.google;
      box.hidden = eng !== 'google' || !g;
      if (box.hidden) return;
      if (g.key) {
        box.innerHTML = `<div class="spk-key-line"><span>${g.key === 'saved'
          ? 'Your Google key is saved on this PC, protected for your Windows account.'
          : 'Your Google key is held until SHOWAVE closes. It is not saved.'}</span>
          <button type="button" class="tb-btn" id="spkKeyForget">Forget key</button></div>`;
        box.querySelector('#spkKeyForget').onclick = () => sendKey('', false);
        return;
      }
      box.innerHTML = `<div class="spk-key-title">Google voices use your own Google AI Studio key</div>
        <div class="spk-note">Get a key at <a href="${KEY_PAGE}" target="_blank" rel="noopener noreferrer">${KEY_PAGE.replace('https://', '')}</a>
          with your Google account, then paste it here. Google sets the cost and the limits of your key.
          With it, your script, the delivery words and the voice name are sent to Google each time you press Generate.
          ${g.keyProblem ? '<br><b>The key saved earlier could not be read. Paste it again.</b>' : ''}</div>
        <div class="spk-inline"><label class="sr-only" for="spkKeyIn">Google AI Studio key</label>
          <input type="password" id="spkKeyIn" autocomplete="off" spellcheck="false" placeholder="Paste your key">
          <button type="button" class="tb-btn on" id="spkKeySave">Use key</button></div>
        <label class="spk-check"><input type="checkbox" id="spkKeyKeep" ${g.canRemember ? 'checked' : 'disabled'}>
          Remember it on this PC${g.canRemember ? '' : ' (not available here)'}</label>`;
      const input = box.querySelector('#spkKeyIn');
      const use = () => sendKey(input.value, box.querySelector('#spkKeyKeep').checked);
      box.querySelector('#spkKeySave').onclick = use;
      input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); use(); } });
    }

    async function sendKey(key, remember) {
      if (busy) return;
      if (!key && !(info && info.google.key)) { say('Paste your Google AI Studio key first.', 'error'); return; }
      busy = true; say(key ? 'Keeping the key…' : 'Forgetting the key…', 'pending');
      try {
        const response = await api('key', { key:String(key || ''), remember:!!remember });
        if (closed) return;
        if (!response.ok) { say(await problem(response), 'error'); return; }
        info = await response.json();
        say(key ? 'Key ready. Google checks it the first time you press Generate.' : 'Key forgotten. Nothing of it is left on this PC.', 'success');
      } catch (error) { if (!closed) say('The key could not be sent to SHOWAVE\'s local server: ' + error.message, 'error'); }
      finally { busy = false; if (!closed) paint(); }
    }

    function paint() {
      const eng = engine(), isGoogle = eng === 'google', ready = isGoogle ? !!(info && info.google.key) : !!(info && info.windows.ok);
      memory.engine = eng;
      voiceOptions(voice); voiceOptions(second);
      keyArea();
      $('spkEngineNote').textContent = !info ? '' : isGoogle
        ? 'Directed delivery, reactions and two-voice dialogue. Your script is sent to Google when you press Generate.'
        : (info.windows.ok ? 'Works without the internet. Nothing leaves this PC. Delivery words and reactions need the Google voices.'
          : 'Windows voices are not available: ' + info.windows.why);
      $('spkFindRow').hidden = !isGoogle || !ready;
      $('spkModelRow').hidden = !isGoogle;
      $('spkRateRow').hidden = isGoogle; $('spkPitchRow').hidden = isGoogle;
      style.disabled = !isGoogle;
      style.placeholder = isGoogle ? 'smooth and unhurried' : 'Needs the Google voices';
      $('spkStyleRow').dataset.off = String(!isGoogle);
      $('spkSecondRow').hidden = !$('spkTwo').checked; $('spkTwoNote').hidden = !$('spkTwo').checked;
      $('spkTagNote').textContent = isGoogle ? 'Pauses and reactions are performed where you place them.'
        : 'Windows voices perform the pauses. Other reactions are left out.';
      for (const tag of panel.querySelectorAll('.spk-tag')) tag.dataset.plain = String(!isGoogle && !/pause|breath/.test(tag.dataset.tag));
      go.disabled = busy || !ready;
      count();
    }

    function count() {
      const n = script.value.length, max = info ? info.limits.script : 0;
      $('spkCount').textContent = n ? n.toLocaleString() + ' characters' + (max && n > max ? ' (too long for one take)' : '') : '';
    }

    function applyCharacter(c, quiet) {
      memory.character = c.id;
      for (const b of panel.querySelectorAll('.spk-char')) b.setAttribute('aria-pressed', String(b.dataset.char === c.id));
      if (!script.value.trim()) { script.value = c.sample; memory.script = c.sample; }
      style.value = memory.style = c.style;
      memory.voice.google = c.voice; memory.rate = c.rate;
      $('spkRate').value = String(c.rate); $('spkRateOut').textContent = c.rate.toFixed(2) + '×';
      paint();
      if (!quiet) say(engine() === 'google' ? `${c.name}: ${c.voice}, ${c.style}.`
        : `${c.name}: the pace is set. Its voice and delivery need the Google voices.`, engine() === 'google' ? 'success' : 'pending');
    }

    function turns() {
      const text = script.value.replace(/\r\n?/g, '\n').trim(), delivery = engine() === 'google' ? style.value.trim() : '';
      if (!$('spkTwo').checked) return { turns:[{ speaker:'A', text, style:delivery }], voices:{ A:voice.value } };
      const out = [], names = [];
      for (const line of text.split('\n')) {
        const words = line.trim();
        if (!words) continue;
        const match = /^([^:<>\n]{1,24}):\s+(\S.*)$/.exec(words);
        if (match) {
          const name = match[1].trim();
          if (!names.includes(name)) names.push(name);
          out.push({ speaker:name, text:match[2], style:delivery });
        } else if (out.length) out[out.length - 1].text += ' ' + words;
        else { names.push('A'); out.push({ speaker:'A', text:words, style:delivery }); }
      }
      const voices = {};
      names.forEach((name, i) => { voices[name] = i === 0 ? voice.value : second.value; });
      return { turns:out, voices, names };
    }

    async function generate() {
      if (busy) return;
      const eng = engine(), plan = turns();
      if (!script.value.trim()) { say('Write the script first.', 'error'); script.focus(); return; }
      if (plan.names && plan.names.length > 2) { say('One take holds two speakers at most: ' + plan.names.join(', ') + '.', 'error'); return; }
      if (plan.names && plan.names.length < 2) { say('For two voices, start the lines with two different names, for example "Anna: …" and "Ben: …".', 'error'); return; }
      const mine = ++token;
      busy = true; drop(); paint();
      say(eng === 'google' ? 'Sending the script to Google and waiting for the voice…' : 'The Windows voice is reading…', 'pending');
      try {
        const response = await api('speak', { engine:eng, turns:plan.turns, voices:plan.voices,
          options:{ rate:Number($('spkRate').value), pitch:$('spkPitch').value, model:$('spkModel').value } });
        if (mine !== token || closed) return;
        if (!response.ok) { say(await problem(response), 'error'); return; }
        let facts = {};
        try { facts = JSON.parse(response.headers.get('X-Speech-Info') || '{}'); } catch (e) {}
        const blob = await response.blob();
        if (mine !== token || closed) return;
        const stamp = new Date(), two = n => String(n).padStart(2, '0');
        sound = { blob, name:`speech-${String(plan.voices[Object.keys(plan.voices)[0]] || 'voice').replace(/[^\w\-]+/g, '-').slice(0, 40)}-${stamp.getFullYear()}${two(stamp.getMonth() + 1)}${two(stamp.getDate())}-${two(stamp.getHours())}${two(stamp.getMinutes())}${two(stamp.getSeconds())}.wav` };
        url = URL.createObjectURL(blob);
        audio.src = url; audio.hidden = false; saveBtn.disabled = false;
        audio.play().catch(() => {});
        const parts = [(facts.voices || []).join(' and '), facts.seconds ? facts.seconds + ' s' : '',
          facts.rate ? 'WAV ' + (facts.rate / 1000) + ' kHz ' + (facts.channels === 1 ? 'mono' : 'stereo') : '',
          (blob.size / 1048576).toFixed(2) + ' MB'].filter(Boolean).join(' · ');
        say('Ready: ' + parts + '. Not saved until you press Download.' +
          (facts.skippedReactions ? ` ${facts.skippedReactions} reaction${facts.skippedReactions === 1 ? ' was' : 's were'} left out: Windows voices cannot perform them.` : ''), 'success');
      } catch (error) {
        if (mine === token && !closed) say('SHOWAVE\'s local server could not be reached: ' + error.message, 'error');
      } finally { if (mine === token) { busy = false; if (!closed) paint(); } }
    }

    async function findVoices() {
      const words = $('spkFind').value.trim();
      if (busy) return;
      busy = true; say('Searching Google\'s voice library…', 'pending');
      try {
        const response = await api('library?search=' + encodeURIComponent(words));
        if (closed) return;
        if (!response.ok) { say(await problem(response), 'error'); return; }
        const all = (await response.json()).voices || [];
        const found = all.filter(v => !STUDIO.some(([name]) => name === v.id));      // studio voices are listed already
        memory.library = found;
        if (found.length) memory.voice.google = found[0].id;
        say(found.length ? `${found.length} voice${found.length === 1 ? '' : 's'} added to the Voice list under "Voice library".`
          : all.length ? 'Those words only match voices already in the Studio voices list.'
          : 'No library voice matches those words.', found.length ? 'success' : 'error');
      } catch (error) { if (!closed) say('SHOWAVE\'s local server could not be reached: ' + error.message, 'error'); }
      finally { busy = false; if (!closed) paint(); }
    }

    /* events */
    for (const radio of panel.querySelectorAll('input[name="spkEngine"]')) radio.addEventListener('change', () => { drop(); say(''); paint(); });
    $('spkChars').addEventListener('click', event => {
      const button = event.target.closest('[data-char]');
      if (button) applyCharacter(CHARACTERS.find(c => c.id === button.dataset.char));
    });
    voice.addEventListener('change', () => { memory.voice[engine()] = voice.value; });
    second.addEventListener('change', () => { memory.second[engine()] = second.value; });
    style.addEventListener('input', () => { memory.style = style.value; });
    script.addEventListener('input', () => { memory.script = script.value; count(); });
    $('spkTwo').addEventListener('change', () => { memory.two = $('spkTwo').checked; paint(); });
    $('spkRate').addEventListener('input', () => { memory.rate = Number($('spkRate').value); $('spkRateOut').textContent = memory.rate.toFixed(2) + '×'; });
    $('spkPitch').addEventListener('change', () => { memory.pitch = $('spkPitch').value; });
    $('spkModel').addEventListener('change', () => { memory.model = $('spkModel').value; });
    $('spkFindGo').addEventListener('click', findVoices);
    $('spkFind').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); findVoices(); } });
    panel.querySelector('.spk-tags').addEventListener('click', event => {
      const button = event.target.closest('[data-tag]');
      if (!button) return;
      const tag = '<' + button.dataset.tag + '>', a = script.selectionStart, b = script.selectionEnd, v = script.value;
      const lead = a > 0 && !/\s$/.test(v.slice(0, a)) ? ' ' : '', tail = /^\S/.test(v.slice(b)) ? ' ' : '';
      script.value = v.slice(0, a) + lead + tag + tail + v.slice(b);
      const at = a + lead.length + tag.length + tail.length;
      script.focus(); script.setSelectionRange(at, at);
      memory.script = script.value; count();
    });
    go.addEventListener('click', generate);
    saveBtn.addEventListener('click', () => {
      if (!sound) return;
      Promise.resolve(save ? save(sound.blob, sound.name) : null)
        .then(where => say(`${sound ? sound.name : 'The WAV'} ${where === 'disk' ? 'written to disk.' : 'downloaded.'}`, 'success'))
        .catch(error => say(error && error.name === 'AbortError' ? 'Not saved.' : 'Could not save: ' + error.message, 'error'));
    });

    /* restore what this window remembers, then ask the server what this PC has */
    script.value = memory.script; style.value = memory.style; $('spkTwo').checked = memory.two;
    $('spkRate').value = String(memory.rate); $('spkRateOut').textContent = Number(memory.rate).toFixed(2) + '×';
    $('spkPitch').value = memory.pitch;
    go.disabled = true; say('Checking the voices on this PC…', 'pending');
    (async () => {
      try {
        const response = await api('status');
        if (closed) return;
        if (!response.ok) { say(await problem(response), 'error'); return; }
        info = await response.json();
      } catch (error) { if (!closed) say('SHOWAVE\'s local server could not be reached: ' + error.message, 'error'); return; }
      const pick = memory.engine || (info.google.key ? 'google' : info.windows.ok ? 'windows' : 'google');
      panel.querySelector(`input[name="spkEngine"][value="${pick}"]`).checked = true;
      $('spkModel').innerHTML = info.google.models.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
      if (memory.model) $('spkModel').value = memory.model;
      if (memory.character) for (const b of panel.querySelectorAll('.spk-char')) b.setAttribute('aria-pressed', String(b.dataset.char === memory.character));
      say(''); paint();
    })();
  }

  return { version:1, open, STUDIO, CHARACTERS };
})();
