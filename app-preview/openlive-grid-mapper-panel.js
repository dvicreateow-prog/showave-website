/* SHOWAVE Grid Tool: the side panel's Mapper-style header.
   The section picker reuses the Grid's own section navigation (the top bar's
   .grid-section-link buttons), so opening, scrolling and the active-section
   state stay in one place; this script only mirrors that state.
   The Show section mounts the shared Show editor (ShowaveShowHeader) inline,
   so its name and description are the Show's own, edited anywhere. */
(function installGridMapperPanel(global) {
  'use strict';
  const doc = global.document;

  function init() {
    const panel = doc.getElementById('leftCol');
    const head = doc.getElementById('gridPanelHead');
    const picker = doc.getElementById('gridPanelSection');
    if (!panel || !head || !picker || picker.dataset.ready) return;
    picker.dataset.ready = 'true';

    const sections = Array.from(panel.querySelectorAll(':scope > details.section[id]'));
    const titleOf = section => {
      const summary = section.querySelector(':scope > summary');
      return (summary ? summary.textContent : section.id).replace(/\s+/g, ' ').trim();
    };
    picker.replaceChildren(...sections.map(section => new Option(titleOf(section), section.id)));

    const sync = () => {
      const active = sections.find(section => section.classList.contains('nav-active')) || sections[0];
      if (active && picker.value !== active.id) picker.value = active.id;
    };
    const watch = new MutationObserver(sync);
    sections.forEach(section => watch.observe(section, { attributes: true, attributeFilter: ['class'] }));
    sync();

    picker.addEventListener('change', () => {
      const section = doc.getElementById(picker.value);
      if (!section) return;
      const link = Array.from(doc.querySelectorAll('.grid-section-link'))
        .find(button => button.dataset.gridSection === section.id);
      if (link) link.click();
      else {
        section.open = true;
        section.scrollIntoView({ block: 'start' });
      }
    });

    head.addEventListener('click', event => {
      const button = event.target.closest('[data-panel-action]');
      if (!button || !head.contains(button)) return;
      const open = button.dataset.panelAction === 'expand';
      sections.forEach(section => { section.open = open; });
    });
  }

  function mountShowFields() {
    const host = doc.getElementById('gridShowFields');
    if (!host || !global.ShowaveShowHeader) return;
    global.ShowaveShowHeader.mount({
      host,
      inline: true,
      fields: ['title', 'description'],
      label: 'Shared Show name and description'
    });
  }

  function start() {
    mountShowFields();
    init();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})(window);
