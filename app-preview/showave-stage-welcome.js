(() => {
  const card = document.getElementById('stageEmpty');
  const panel = card.querySelector('#showave-start-panel');
  const hero = panel.querySelector('.stage-home-hero');
  const frames = hero.querySelector('.showave-cover-frames');
  const cover = window.OpenLiveSplashCover;
  function renderCover(value) {
    frames.hidden = value.custom;
    hero.style.backgroundImage = value.custom ? 'url(' + JSON.stringify(value.url) + ')' : '';
  }
  if (cover) {
    cover.subscribe(renderCover);
    renderCover(cover.get());
    cover.load().catch(() => {});
  }


  // Home is owned by the outer workspace. Read its layout in that coordinate
  // system, then translate into this frame so the Stage sidebar cannot shift it.
  function alignWithHome() {
    if (!window.frameElement || card.hidden) return;
    const host = window.frameElement;
    const home = host.ownerDocument.getElementById('showave-start-panel');
    const backdrop = home?.closest('#showave-start-backdrop');
    if (!backdrop) return;
    const savedStyle = backdrop.getAttribute('style');
    try {
      if (backdrop.hidden) {
        backdrop.style.setProperty('visibility', 'hidden', 'important');
        backdrop.style.setProperty('display', 'grid', 'important');
      }
      const bounds = home.getBoundingClientRect();
      const frame = host.getBoundingClientRect();
      if (!bounds.width || !frame.width) return;
      const width = Math.min(bounds.width, window.innerWidth);
      const left = Math.max(0, Math.min(bounds.left - frame.left, window.innerWidth - width));
      const sizes = {
        left, top: bounds.top - frame.top, width, height: bounds.height,
        cover: home.querySelector('.showave-start-hero').getBoundingClientRect().height,
        body: home.querySelector('.showave-start-body').getBoundingClientRect().height
      };
      for (const [name, value] of Object.entries(sizes)) {
        card.style.setProperty('--stage-home-' + name, value + 'px');
      }
    } finally {
      if (savedStyle === null) backdrop.removeAttribute('style');
      else backdrop.setAttribute('style', savedStyle);
    }
  }
  window.addEventListener('resize', alignWithHome);
  alignWithHome();

  let visible = false;
  let globe;
  let loading;
  function sync() {
    if (card.hidden || !visible || document.hidden) {
      globe?.hide();
      return;
    }
    if (globe) {
      if (!globe.state().requested) globe.show(panel);
    } else if (!loading) {
      loading = import('./openlive-home-globe.js').then(module => {
        globe = module;
        sync();
      }).catch(() => { loading = null; });
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) alignWithHome();
    sync();
  }).observe(card);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
})();

