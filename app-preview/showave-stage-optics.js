/* SHOWAVE Stage: exact optics per ACME light (stage-lights step 4, 2026-11-27).
   Beam, field and zoom angles from ACME's own papers: the leaflet (spec sheet) of each product, and the user manual
   where the leaflet text gave none (TANGO). Every figure carries the line it was read from; tests\optics.cjs checks
   each line against the text on disk and each chart name against the installed GSL5 profiles. Nothing here is
   estimated: a product whose papers on disk state no angle is listed in UNSTATED and the Stage keeps drawing it
   with its generic angle, saying so.
   - Zoom: the stated range, end to end, in the direction the product's zoom channel names on ACME's DMX chart
     ("Wide→Narrow", "Narrow to Wide", "ZOOM 40°→6°"). Positions in between are read linearly, as the chart's sweep.
   - Frost: where the leaflet's angles belong to the frost channel's steps, matched in the chart's order, and the
     chart's % band sweeps between the first and the last stated pair.
   - Options: a lens the light is ordered with, a lens set by hand, or an optical mode the chart does not tie to a
     channel. Each light keeps its choice in the Stage layout (ShowaveStage.setLightLens); until one is chosen the
     first option the leaflet lists is drawn, and the Lights panel says so.
   - Sections: a light with several sources states an angle per source; bars draw each cell with its own.
   - Beam angle = where the light falls to half; field angle = where it falls to a tenth. shape() turns the pair into
     the renderer's cone width and edge softness, so the drawn beam crosses half and a tenth at those angles.
   - Colour wheels and colour presets: WHEELS holds a colour per slot ONLY from real data (ACME's manuals for the
     numbered wheels, LEE's published colours for the LEE presets). It is empty until that data is in, so those
     lights still draw white or as their LEDs mix; colourFor() is the mechanism the Stage and the Lights panel use.
   SHOWAVE's own code and data, read from ACME's published leaflets, manuals and DMX charts. */
(function installShowaveStageOptics(global) {
  'use strict';
  if (global.ShowaveStageOptics) return;
  const L = 'leaflet', U = 'user manual', D = 'DMX chart';
  const WN = 'wide-narrow', NW = 'narrow-wide';
  const bf = (beam, field) => (field == null ? { beam } : { beam, field });

  const TABLE = {
    'AECO-15': { zoom: { range: [5, 52], dir: WN }, sources: [[L, 'Zoom Range: 5°-52°'], [D, 'Zoom, wide to narrow']] },
    'AECO-5': { zoom: { beam: [6.5, 54], dir: WN }, sources: [[L, 'Beam Angle: 6.5°-54°'], [D, 'Wide→Narrow']] },
    'ARES': { beam: 1.3, sources: [[L, 'Beam Angle: 1.3°']] },
    'ARES-IP': { beam: 1.3, sources: [[L, 'Beam Angle: 1.3°']] },
    'BLINDER-LINE-10-IP': {
      frost: { steps: { 'Null': bf(23, 47), 'Frost 1': bf(31, 74), 'Frost 2': bf(54, 130) }, sweep: [bf(23, 47), bf(54, 130)] },
      sources: [[L, '23°, 31°, 54° (W)'], [L, '47°, 74°, 130° (W)'], [L, '24°, 32°, 54° (RGBA)'], [L, '49°, 79°, 131° (RGBA)'], [D, 'Frost 1'], [D, 'Frost 2']],
      note: 'The leaflet gives three angles for its white LEDs; they are matched in order to the frost channel\'s Null, Frost 1 and Frost 2. RGBA: beam 24°, 32°, 54°, field 49°, 79°, 131° (drawn with the white figures).'
    },
    'BLINDER-LINE-5-IP': {
      frost: { steps: { 'Null': bf(23, 46), 'Frost 1': bf(34, 88), 'Frost 2': bf(52, 127) }, sweep: [bf(23, 46), bf(52, 127)] },
      sources: [[L, '23°, 34°, 52° (W)'], [L, '46°, 88°, 127° (W)'], [L, '24°, 33°, 55° (RGBA)'], [L, '48°, 85°, 131° (RGBA)'], [D, 'Frost 1'], [D, 'Frost 2']],
      note: 'The leaflet gives three angles for its white LEDs; they are matched in order to the frost channel\'s Null, Frost 1 and Frost 2. RGBA: beam 24°, 33°, 55°, field 48°, 85°, 131° (drawn with the white figures).'
    },
    'COMET': { zoom: { range: [5, 15], dir: NW }, sources: [[L, 'Zoom Range: 5°-15°'], [D, 'Narrow→Wide']] },
    'COOLIE-186': {
      options: { label: 'Lens', why: 'ordered with the light', list: [{ name: 'D15', beam: 18, field: 37 }, { name: 'D25', beam: 22, field: 45 }, { name: 'D30', beam: 24, field: 53 }, { name: 'D45', beam: 43, field: 77 }, { name: 'D60', beam: 58, field: 95 }] },
      sources: [[L, 'Beam Angle: 18°, 22°, 24°, 43°, 58°'], [L, 'Field Angle:37°, 45°, 53°, 77°, 95°'], [L, 'Order Lens Options: D15, D25, D30, D45, D60']],
      note: 'Five lens options are ordered with the light; the five beam and field angles are listed in the same order.'
    },
    'ELLIPSOIDAL-300-WW': {
      options: { label: 'Lens', why: 'the framing module fitted', list: [5, 11, 14, 19, 26, 36, 50, 70].map(a => ({ name: a + '°', beam: a })) },
      sources: [[L, 'Framing Module Beam Angle Options 1: 5°/11°/14°/19°/26°'], [L, 'Framing Module Beam Angle Options 2: 36°/ 50°/70°']]
    },
    'ELLIPSOIDAL-40-DMX-WW': {
      options: { label: 'Lens', why: 'the lens tube fitted', list: [19, 26, 36, 50].map(a => ({ name: a + '°', beam: a })) },
      sources: [[L, 'Beam Angle: 19°/26°/36°/50°']]
    },
    'GEIST-BSWF': { zoom: { beam: [6.5, 54], dir: WN }, sources: [[L, 'Beam Angle: 6.5°-54°'], [D, 'Wide→Narrow']] },
    'GEMINI': {
      zoom: { beam: [2.8, 31], field: [5, 46], dir: WN },
      sections: [{ cells: 'LED White', beam: 96, field: 116, name: 'strobe' }],
      sources: [[L, 'Beam Angle: 2.8°- 31°'], [L, 'Field Angle: 5°-46°'], [L, 'Beam Angle: 96°'], [L, 'Field Angle: 116°'], [D, 'ZOOM Wide to Narrow']],
      note: 'Beam/wash batten: beam 2.8° to 31°, field 5° to 46° on the zoom. Strobe: beam 96°, field 116°.'
    },
    'HUELINE-16-IP': {
      frost: { steps: {}, sweep: [bf(21, 45), bf(49, 109)] },
      sources: [[L, 'Beam Angle: 21°-49°'], [L, 'Field Angle: 45°-109°'], [D, 'FROST']],
      note: 'The bar has no zoom; its stated range is read as its frost (FROST 0% to 100%).'
    },
    'HYPERZONE': { zoom: { beam: [3, 32], field: [4.8, 45], dir: NW }, sources: [[L, 'Beam Angle: 3°-32°'], [L, 'Field Angle: 4.8°-45°'], [D, 'ZOOM Narrow to Wide']] },
    'LIGHTNING': {
      beam: 102,
      sections: [{ cells: 'CW Pixel', beam: 3.5, name: 'CW beams' }],
      sources: [[L, 'RGBW: 102°'], [L, 'CW Beam: 3.5°']],
      note: 'RGBW wash 102°; the 30 CW beams 3.5°.'
    },
    'LIGHTNING-X': {
      beam: 2.6,
      sections: [{ cells: 'Beam CW', beam: 2.6, name: 'beam' }, { cells: 'Line 1 CW', beam: 107, name: 'strobe line' }],
      sources: [[L, '2.6° (10W CW)'], [L, '107° 21W CW']],
      note: 'Beam (10W CW) 2.6°; the strobe line (21W CW, the chart\'s Line 1 CW) 107°. The wash zones and the strip line state no angle.'
    },
    'LINEFORCE-10-IP': {
      frost: { steps: { 'No Function': bf(14, 30), 'Frost 1 (30°)': { beam: 30 }, 'Frost 2 (50°)': { beam: 50 } }, sweep: [bf(14, 30), bf(57, 139)] },
      sources: [[L, 'Beam Angle: 14°-57°'], [L, 'Field Angle: 30°-139°'], [D, 'Frost 1 (30°)'], [D, 'Frost 2 (50°)']],
      note: 'The bar has no zoom; its stated range is read as its frost: none 14° / 30°, the 0-100% band up to 57° / 139°. The chart prints Frost 1 (30°) and Frost 2 (50°), read as their beam angles. The first of the four frost channels is drawn for the whole bar.'
    },
    'LYRA': { zoom: { range: [6, 50], dir: WN }, sources: [[L, 'Zoom Range: 6°-50°'], [D, 'Wide→Narrow']] },
    'LYRA-BW': { zoom: { beam: [4.5, 40], field: [5, 60], dir: WN }, sources: [[L, 'Beam Angle: 4.5°-40°'], [L, 'Field Angle: 5°-60°'], [D, 'Wide→Narrow']] },
    'MANA-HYBRID': { zoom: { beam: [2, 45], dir: WN }, sources: [[L, 'Beam Angle: 2°-45°'], [D, 'Wide→Narrow']] },
    'MANA-PROFILE': { zoom: { beam: [3.5, 45], dir: WN }, sources: [[L, 'Beam Angle: 3.5°-45°'], [D, 'ZOOM Wide→Narrow']] },
    'NEOZONE': { zoom: { beam: [3.5, 28.5], field: [5, 50], dir: NW }, sources: [[L, 'Beam Angle: 3.5°-28.5°'], [L, 'Field Angle: 5°-50°'], [D, 'ZOOM 5°-50°']] },
    'OXYGEN': { zoom: { beam: [4.5, 36.5], field: [8.5, 56.5], dir: WN }, sources: [[L, 'Beam Angle: 4.5°-36.5°'], [L, 'Field angle: 8.5°-56.5°'], [D, 'Zoom, wide to narrow']] },
    'PASODOBLE': { beam: 16, field: 27, sources: [[L, 'Beam Angle: 16°'], [L, 'Field Angle: 27°'], [U, 'Beam Angle: 14°'], [U, 'Field Angle: 25°']], note: 'The user manual says beam 14°, field 25°; the leaflet\'s 16° and 27° are drawn.' },
    'PIXEL-LINE-IP': {
      beam: 101, field: 149,
      sections: [{ cells: 'White', beam: 108, field: 152, name: 'CW' }],
      sources: [[L, 'RGB Beam Angle: 101°'], [L, 'CW Beam Angle: 108°'], [L, 'RGB Field Angle: 149°'], [L, 'CW Field Angle: 152°']],
      note: 'RGB pixels: beam 101°, field 149°. CW (the chart\'s White cells): beam 108°, field 152°.'
    },
    'PIXEL-LINE-IP-500': {
      beam: 102, field: 149,
      sections: [{ cells: 'White', beam: 108, field: 152, name: 'CW' }],
      sources: [[L, 'RGB Beam Angle: 102°'], [L, 'CW Beam Angle: 108°'], [L, 'RGB Field Angle: 149°'], [L, 'CW Field Angle: 152°']],
      note: 'RGB pixels: beam 102°, field 149°. CW (the chart\'s White cells): beam 108°, field 152°.'
    },
    'PULSAR-S2': {
      zoom: { beam: [2.5, 28], field: [4.4, 36], dir: WN },
      sources: [[L, 'Beam angle: 2.5°-28°'], [L, 'Field angle: 4.4°-36°'], [L, 'Pixel section: 115°'], [L, 'Strobe section: 108°'], [L, '10W Beam section: 3.5°'], [D, 'WideNarrow']],
      note: 'The head\'s beam is the beam/wash section on the zoom. Pixel section 115°, strobe section 108° and 10W beam section 3.5° are stated but not drawn as separate beams. The chart\'s zoom reads "WideNarrow" (its arrow was lost), read as wide to narrow.'
    },
    'SAGITTA-IP': { beam: 2, sources: [[L, 'Beam Angle: 2°']] },
    'SANDANE-FROST': {
      frost: { steps: { 'Frost 1': bf(18, 37), 'Frost 2': bf(36, 96), 'Frost 3': bf(53, 128) }, sweep: [bf(18, 37), bf(53, 128)] },
      sources: [[L, 'Beam Angle: 18°, 36°, 53°'], [L, 'Field Angle: 37°, 96°, 128°'], [L, 'Frost effect for different flood ranges'], [D, 'Frost 3']],
      note: 'Three flood ranges by frost, matched in order to the chart\'s Frost 1, Frost 2 and Frost 3; its Frost band sweeps between the first and the last.'
    },
    'SOLAR-WIND': { zoom: { beam: [3, 50], dir: WN }, sources: [[L, 'Beam Angle: 3°-50°'], [D, 'Wide→Narrow']] },
    'STAGE-PAR-100-COLOUR-IP': {
      options: { label: 'Lens', why: 'set by hand on the light', list: [7, 11.5, 16, 20.5, 25].map(a => ({ name: a + '°', beam: a })) },
      sources: [[L, 'Beam Angle: 7°/11.5°/16°/20.5°/25°'], [U, 'The beam angle can be adjusted manually']]
    },
    'STAGE-PAR-100-IP-CW': { options: { label: 'Lens', why: 'set on the light', list: [9, 15, 20, 25, 30].map(a => ({ name: a + '°', beam: a })) }, sources: [[L, 'Beam Angle: 9°/15°/20°/25°/30°']] },
    'STAGE-PAR-100-IP-WW': { options: { label: 'Lens', why: 'set on the light', list: [9, 15, 20, 25, 30].map(a => ({ name: a + '°', beam: a })) }, sources: [[L, 'Beam Angle: 9°/15°/20°/25°/30°']] },
    'STAGE-PAR-400-ZOOM-IP': {
      zoom: { beam: [6, 38], field: [11, 59], dir: WN },
      sources: [[L, 'Beam Angle: 6°-38°'], [L, 'Field Angle: 11°-59°'], [D, 'ZOOM 40°→6°'], [U, 'Beam Angle: 6°~40°'], [U, 'Spot Angle: 10°-60°']],
      note: 'The user manual and the chart say 6° to 40° (manual field 10° to 60°); the leaflet\'s 6° to 38° and 11° to 59° are drawn.'
    },
    'SUPER-DOTLINE': {
      zoom: { beam: [2.8, 31], field: [5, 46], dir: WN },
      sources: [[L, 'Beam Angle: 2.8°-31° (Beam section)'], [L, 'Field Angle: 5°-46° (Beam section)'], [D, 'Wide→Narrow']],
      note: 'The beam section (the chart\'s Main Pixel cells) on the zoom. The two lines state no angle.'
    },
    'SUPERNOVA': { zoom: { range: [4, 48], dir: WN }, sources: [[L, 'Zoom Range: 4°-48°'], [D, 'Wide→Narrow']] },
    'TANGO': { beam: 6, field: 11, sources: [[U, 'Beam Angle: 6°'], [U, 'Field Angle: 11°']], note: 'From the user manual: the leaflet\'s text could not be read.' },
    'THEATRE-SPOT-300-WW': { zoom: { range: [15, 53], dir: '' }, sources: [[L, 'Zoom Range: 15°-53°'], [D, 'ZOOM 0%→100%']], note: 'The chart\'s zoom reads "0%→100%" and does not say which end is narrow; drawn with DMX 0 at 15°.' },
    'THEATRE-SPOT-500-CW': { zoom: { range: [14, 74], dir: NW }, sources: [[L, 'Zoom Range: 14°-74°CW/WW'], [D, 'Narrow→Wide']] },
    'THEATRE-SPOT-500-WW': { zoom: { range: [14, 74], dir: NW }, sources: [[L, 'Zoom Range: 14°-74°CW/WW'], [D, 'Narrow→Wide']] },
    'THEATRE-SPOT-500-RGBWW': { zoom: { range: [14, 64], dir: NW }, sources: [[L, '14°-64°RGBWW'], [D, 'ZOOM Narrow-Wide']] },
    'THETA': {
      zoom: { beam: [4, 32], field: [7.4, 51], dir: NW, attr: 'wash-zoom' },
      sources: [[L, 'Zoom Range: 4°-51° (40W RGBW LED)'], [L, 'Beam Angle (30 x 40W RGBW LED):'], [L, '4° 32°'], [L, 'Field Angle (30 x 40W RGBW LED):'], [L, '7.4° 51°'], [L, 'Beam Angle: 3° (200W LED)'], [D, 'WASH ZOOM'], [D, 'Narrow→Wide']],
      note: 'The wash ring (30 x 40W RGBW) on its wash zoom: beam 4° to 32°, field 7.4° to 51°, from the leaflet\'s photometric figures. The 200W centre beam is 3° and is not drawn as a separate beam.'
    },
    'THUNDER-IP': { field: 110, sources: [[L, 'Field Angle: 110°']] },
    'THUNDERBOLT': { beam: 22, sources: [[L, 'Beam Angle: 22°']] },
    'TORNADO': { zoom: { beam: [3, 30], field: [4, 35], dir: WN }, sources: [[L, 'Beam Angle: 3°-30°'], [L, 'Field Angle: 4°-35°'], [D, 'Wide→Narrow']] },
    'TV-LIGHT-PANEL-1000-WW': { beam: 110, sources: [[L, 'Beam Angle: 110°']] },
    'TV-LIGHT-PANEL-3000': { beam: 110, field: 160, sources: [[L, 'Beam Angle: 110°'], [L, 'Field Angle: 160°']] },
    'ULTRA-BLINDER-IP': { beam: 49, field: 82, sources: [[L, 'Beam Angle: 49°'], [L, 'Field Angle: 82°']] },
    'ULTRA-PAR-IP': { beam: 50, field: 84, sources: [[L, 'Beam Angle: 50°'], [L, 'Field Angle: 84°']] },
    'VOLTKA': { beam: 116, sources: [[L, 'Beam Angle: 116°']] },
    'WILLOW-200': {
      options: { label: 'Mode', why: 'the chart does not say which value of ANGLE/FROST gives which', list: [{ name: 'Beam mode 9.5°', beam: 9.5 }, { name: 'Beam mode 13°', beam: 13 }, { name: 'Wash mode 17°', beam: 17 }] },
      sources: [[L, '9.5°/13° (Beam Mode)'], [L, '17° (Wash Mode)'], [D, 'ANGLE/FROST']]
    },
    'WILLOW-500': {
      options: { label: 'Mode', why: 'the papers do not say which channel value gives which', list: [1, 3, 6.5, 10].map(a => ({ name: 'Beam ' + a + '°', beam: a })).concat([{ name: 'Wash 12°', beam: 12 }, { name: 'Wash 23°', beam: 23 }]) },
      sources: [[L, 'Beam Angle: 1°/3 °/6.5°/10°'], [L, 'Wash Angle: 12°-23°']],
      note: 'The wash angle 12° to 23° is the zoom band of the FROST channel, whose direction is not stated: its two ends are offered.'
    },
    'ZEUS': {
      options: { label: 'Mode', why: 'the chart does not say which channel selects it', list: [{ name: 'Beam mode', zoom: { range: [1.6, 27], dir: WN } }, { name: 'Spot mode', zoom: { range: [2.3, 44], dir: WN } }, { name: 'Wash mode', zoom: { range: [8, 60], dir: WN } }] },
      sources: [[L, 'Beam Mode: 1.6°-27°'], [L, 'Spot Mode: 2.3°-44°'], [L, 'Wash Mode: 8°-60°'], [D, 'Wide→Narrow']]
    }
  };
  /* Read 2026-11-28 from the specification sheets downloaded that day (ACME names its leaflets "Specification Sheet";
     the first download took only files named Leaflet / Brochure / Datasheet, so these twelve were missing). */
  Object.assign(TABLE, {
    'AUTOLUX': { zoom: { range: [11, 42], dir: WN }, sources: [[L, 'Zoom Range: 11°-42°'], [D, 'ZOOM Wide to Narrow']] },
    'BEAMONE-PRO': { beam: 2, sources: [[L, 'Beam Angle: 2°']] },
    'CYCLONE': {
      zoom: { beam: [4, 30], field: [5, 35], dir: '' },
      sources: [[L, 'Beam Angle: 4°-30°'], [L, 'Field Angle: 5°-35°'], [D, '0%➡100%']],
      note: 'The chart\'s zoom reads "0%➡100%" and the light has a Zoom Invert setting, so which end DMX 0 is is not stated; drawn with DMX 0 at 4°.'
    },
    'HUE-6-IP': { zoom: { range: [6, 50], dir: '' }, sources: [[L, 'Zoom Range: 6°-50°'], [D, 'Zoom'], [D, '0%→100%']], note: 'The chart\'s zoom reads "0%→100%" and does not say which end is narrow; drawn with DMX 0 at 6°.' },
    'LINEFORCE-5-IP': {
      frost: { steps: { 'No Function': bf(14, 29) }, sweep: [bf(14, 29), bf(55, 136)] },
      sources: [[L, 'Beam Angle: 14°-55°'], [L, 'Field Angle: 29°-136°'], [D, 'Frost 1'], [D, 'Frost 2']],
      note: 'The bar has no zoom; its stated range is read as its frost: none 14° / 29°, the 0-100% band up to 55° / 136°. Its chart\'s Frost 1 and Frost 2 state no angle and are drawn without frost. The first of the four frost channels is drawn for the whole bar.'
    },
    'PHOTON-HYBRID-500': {
      options: { label: 'Mode', why: 'the chart does not say which channel switches it', list: [{ name: 'Beam', zoom: { range: [0.9, 22], dir: WN } }, { name: 'Spot', zoom: { range: [3.5, 29], dir: WN } }, { name: 'Wash', zoom: { range: [4.5, 40], dir: WN } }] },
      sources: [[L, 'Beam: 0.9°-22°'], [L, 'Spot: 3.5°-29°'], [L, 'Wash: 4.5°-40°'], [D, 'Wide→Narrow']],
      note: 'Three switchable zoom ranges.'
    },
    'PIXEL-LINE-SLIM': { beam: 74, field: 114, sources: [[L, 'Beam Angle: 74°'], [L, 'Field Angle: 114°']] },
    'PULSAR-PLUS-S2': {
      zoom: { beam: [3.5, 24], field: [5, 30], dir: WN },
      sources: [[L, 'Beam/Wash: 3.5°-24°'], [L, 'Beam/Wash: 5°-30°'], [L, '10W Beam: 3.5°'], [D, 'Wide→Narrow']],
      note: 'The head\'s beam is the beam/wash section on the zoom; the 10W beam section (3.5°) and the 3W CW section are not drawn separately.'
    },
    'SANA-BEAM': {
      zoom: { range: [1.9, 8], dir: '' },
      sources: [[L, 'Zoom Range: 1.9°-8°'], [D, '0% →100%']],
      note: 'Only the 29-channel mode has the zoom; its chart reads "0% →100%" and the light has a Zoom Invert setting, so the direction is not stated: drawn with DMX 0 at 1.9°, and at 1.9° in the modes without the zoom.'
    },
    'SANA-PROFILE': { zoom: { range: [3.9, 50], dir: WN }, sources: [[L, 'Zoom Range: 3.9°-50°'], [D, 'Wide→Narrow']] },
    'SKYTRK': { beam: 0.5, sources: [[L, 'Beam Angle: 0.5°']] },
    'SUPERNOVA-LT': {
      options: { label: 'Mode', why: 'the papers do not say which setting gives which', list: [{ name: 'Standard optical zoom', zoom: { range: [3.6, 52.5], dir: WN } }, { name: 'Using beam reducer', zoom: { range: [1.9, 25], dir: WN } }, { name: 'Long-throw (using iris)', zoom: { range: [0.9, 5], dir: WN } }] },
      sources: [[L, 'Standard Optical Zoom: 3.6°-52.5°'], [L, 'Using Beam Reducer: 1.9°- 25°'], [L, 'Long-Throw Mode(Using Iris): 0.9° - 5°'], [D, 'ZOOM Wide→Narrow']]
    }
  });
  /* ACME products whose papers state no angle keep the Stage's generic drawing (none since 2026-11-28). The figures
     on ACME's product pages were saved with HTML comments mixed in and two pages carry another product's figures
     (WILLOW 500's page shows SOLAR WIND's 3°-50°), so they are never used. */
  const UNSTATED = {};
  const WHEELS = Object.create(null);

  /* ------------------------------------------------------------------ finding a light's entry */
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const level = v => Math.min(1, Math.max(0, num(v && typeof v === 'object' ? v.value : v, 0)));
  const lerp = (pair, f) => pair[0] + (pair[1] - pair[0]) * f;
  const rad = d => d * Math.PI / 180;
  const deg = n => String(Number(n.toFixed(1)));
  const semOf = ch => String(ch && (ch.semantic || ch.attribute) || '').toLowerCase();
  function slugOf(profile) {
    if (!profile) return '';
    const src = profile.source || {}, m = /\/item\/([^/?#]+)/i.exec(String(src.origin || ''));
    if (m && /acme/i.test(String(src.provider || profile.manufacturer || ''))) return decodeURIComponent(m[1]).toUpperCase();
    const id = String(profile.id || '').toLowerCase();
    if (!id.startsWith('acme-')) return '';
    return Object.keys(TABLE).concat(Object.keys(UNSTATED)).filter(s => id.startsWith('acme-' + s.toLowerCase() + '-')).sort((a, b) => b.length - a.length)[0] || '';
  }
  const records = new WeakMap();
  function forProfile(profile) {
    if (!profile || typeof profile !== 'object') return null;
    if (records.has(profile)) return records.get(profile);
    const slug = slugOf(profile), entry = slug && TABLE[slug] || null;
    const rec = !slug ? null : entry ? { slug, entry, profile, fixedBeam: entry.beam != null && !entry.zoom && !entry.frost && !entry.options ? entry.beam : null } : { slug, entry: null, unstated: UNSTATED[slug] || 'no stated angle', profile };
    records.set(profile, rec);
    return rec;
  }
  const channelOf = (profile, key) => (profile && profile.channels || []).find(ch => semOf(ch) === key || String(ch.attribute || '').toLowerCase() === key) || null;
  function bandAt(ch, f) {
    const dmx = Math.round(f * (Number(ch.bits) === 16 ? 65535 : 255));
    return (ch.functions || []).find(b => dmx >= Number(b.dmxStart) && dmx <= Number(b.dmxEnd)) || null;
  }
  const nameKey = s => String(s || '').toLowerCase().replace(/\s+/g, '');

  /* ------------------------------------------------------------------ angles now */
  function optionOf(entry, lens) {
    const list = entry.options.list;
    return list.find(o => o.name === lens) || list[0];
  }
  function evaluate(optic, rec, values) {
    if (optic.zoom) {
      const z = optic.zoom, ch = channelOf(rec.profile, z.attr || 'zoom');
      let f = ch ? level(values && values[ch.attribute]) : 0;
      if (z.dir === WN) f = 1 - f;
      const beam = lerp(z.beam || z.range, f), field = z.field ? lerp(z.field, f) : null;
      return { beam, field, kind: z.range ? 'zoom range' : 'zoom' };
    }
    if (optic.frost) {
      const fr = optic.frost, ch = channelOf(rec.profile, 'frost');
      const f = ch ? level(values && values[ch.attribute]) : 0, band = ch ? bandAt(ch, f) : null;
      const name = band ? String(band.name || band.id || '').trim() : '';
      const step = Object.keys(fr.steps).find(k => nameKey(k) === nameKey(name));
      if (step) { const s = fr.steps[step]; return { beam: s.beam, field: s.field == null ? null : s.field, kind: 'frost ' + step }; }
      const sweep = !band || /%|^frost$/i.test(name) || (ch.functions || []).length <= 1;
      const start = band ? Number(band.dmxStart) : 0, end = band ? Number(band.dmxEnd) : 255, dmx = f * (Number(ch && ch.bits) === 16 ? 65535 : 255);
      const t = sweep && end > start ? Math.min(1, Math.max(0, (dmx - start) / (end - start))) : 0;
      const [a, b] = fr.sweep;
      return { beam: a.beam + (b.beam - a.beam) * t, field: a.field != null && b.field != null ? a.field + (b.field - a.field) * t : null, kind: 'frost' };
    }
    if (optic.beam == null && optic.field == null) return null;
    return { beam: optic.beam == null ? null : optic.beam, field: optic.field == null ? null : optic.field, kind: 'fixed' };
  }
  /* Which source of a light with several draws a cell: the one lit strongest in that cell. In GSL5's ACME data one
     cell can hold two sources (a PIXEL LINE segment: its RGB channels named "Pixel N", its white one "White N"), so
     each colour channel is matched to a section by its own cell name; a cell with one source matches by its name. */
  const COLOURISH = /red|green|blue|white|amber|lime|uv|cyan|magenta|yellow|(^|-)cw|(^|-)ww/;
  function cellSources(rec) {
    if (rec.cellSources) return rec.cellSources;
    const map = new Map(), match = name => rec.entry.sections.find(x => String(name || '').startsWith(x.cells)) || null;
    (rec.profile.channels || []).forEach(ch => {
      if (!ch.cell || !ch.cell.id || !COLOURISH.test(semOf(ch))) return;
      if (!map.has(ch.cell.id)) map.set(ch.cell.id, []);
      map.get(ch.cell.id).push({ attr: ch.attribute, section: match(ch.cell.name) });
    });
    rec.cellSources = map;
    return map;
  }
  function sectionFor(rec, values, o) {
    const e = rec.entry;
    if (!e.sections) return null;
    const list = o.cellId ? cellSources(rec).get(o.cellId) : null;
    if (list && list.length) {
      let best = null, top = 0.004;
      list.forEach(src => { const v = level(values && values[src.attr]); if (v > top) { top = v; best = src; } });
      if (best) return best.section;   // null: the light's main optics
    }
    return o.cellName ? e.sections.find(x => String(o.cellName).startsWith(x.cells)) || null : null;
  }
  /* What the light draws now. opts: { lens, cellName, cellId }. Null where nothing is stated (the Stage keeps its own). */
  function cone(rec, values, opts) {
    if (!rec || !rec.entry) return null;
    const o = opts || {}, e = rec.entry;
    let optic = e, section = '';
    const s = sectionFor(rec, values, o);
    if (s) { optic = s; section = s.name || s.cells; }
    let option = '';
    if (optic === e && e.options) { const chosen = optionOf(e, o.lens); option = chosen.name; optic = chosen; }
    const out = evaluate(optic, rec, values);
    if (!out) return null;
    return Object.assign(out, { section, option, chosen: !!(option && o.lens === option) });
  }

  /* ------------------------------------------------------------------ the drawn shape
     Mirrors the volumetric beam's profile across the beam in showave-stage-gl.js (VBEAM_FS: an edge from 1 - e to 1 + e
     with e = mix(0.07, 0.55, soft), over a centre that rises 1.45 hard or 1.85 soft). Measured once: where each
     softness falls to half and to a tenth of its centre. Change this with that shader. */
  const T10 = 0.19580;    // smoothstep reaches a tenth at this fraction of its ramp
  const PROFILE = (() => {
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const P = (x, s) => { const e = 0.07 + 0.48 * s; return (1 - smooth(1 - e, 1 + e, x)) * ((1 + 0.45 * Math.exp(-x * x * 3.2)) * (1 - s) + 1.85 * Math.exp(-x * x * 1.5) * s); };
    const at = (s, k) => { const top = P(0, s) * k; let lo = 0, hi = 2; for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (P(m, s) > top) lo = m; else hi = m; } return (lo + hi) / 2; };
    return Array.from({ length: 41 }, (_, i) => { const s = i / 40, x50 = at(s, 0.5), x10 = at(s, 0.1); return { s, x50, x10, r: x10 / x50 }; });
  })();
  const rowAt = s => { const i = Math.min(PROFILE.length - 2, Math.floor(s * (PROFILE.length - 1))), a = PROFILE[i], b = PROFILE[i + 1], t = s * (PROFILE.length - 1) - i; return { x50: a.x50 + (b.x50 - a.x50) * t, x10: a.x10 + (b.x10 - a.x10) * t }; };
  /* beam / field in degrees (either may be null), soft = the softness the light has anyway (its frost, a type's
     default). Returns the renderer's cone: tanHalf and soft for the beam in the haze, cosOuter / cosInner for the
     light it throws (null when no field is stated: the Stage keeps its own ratio), and capped when the stated edge is
     softer than the renderer can draw. */
  function shape(beam, field, soft) {
    let s = Math.min(1, Math.max(0, num(soft, 0))), capped = false;
    const tb = beam != null ? Math.tan(rad(Math.min(beam, 178) / 2)) : null, tf = field != null ? Math.tan(rad(Math.min(field, 178) / 2)) : null;
    if (tb != null && tf != null && tf > tb) {
      const want = tf / tb;
      let i = PROFILE.findIndex(row => row.r >= want);
      let fit;
      if (i < 0) { fit = 1; capped = true; } else if (i === 0) fit = 0; else { const a = PROFILE[i - 1], b = PROFILE[i]; fit = a.s + (b.s - a.s) * (want - a.r) / (b.r - a.r); }
      s = Math.max(s, fit);
    }
    const row = rowAt(s);
    const tanHalf = tb != null ? tb / row.x50 : tf / row.x10;
    let cosOuter = null, cosInner = null;
    if (beam != null && field != null && field > beam) {
      const cb = Math.cos(rad(beam / 2)), cf = Math.cos(rad(Math.min(field, 176) / 2)), span = (cb - cf) / (0.5 - T10);
      cosOuter = Math.max(Math.cos(rad(88)), cf - T10 * span);
      cosInner = cosOuter + span / Math.max(0.3, 1 - 0.7 * s);   // the surface light narrows its ramp by 0.7 x soft
    }
    return { tanHalf, soft: s, cosOuter, cosInner, capped };
  }

  /* ------------------------------------------------------------------ colour wheels and presets (data only) */
  /* spec: { attr: 'color-wheel' | 'color-macro', mode: 'filter' (multiplies the light) | 'preset' (replaces the mix),
     slots: { 'Color 1': [r, g, b] in linear light, ... }, source: 'where the colours were read' } */
  /* One spec per wheel or preset channel of a product (a light can have two wheels, or a wheel and presets). */
  function setWheelColours(slug, spec) {
    const key = String(slug || '').toUpperCase();
    if (!key || !spec || !spec.slots || !spec.source) throw new TypeError('A wheel needs a product, slot colours and their source.');
    const slots = {};
    Object.keys(spec.slots).forEach(k => { const c = spec.slots[k]; if (Array.isArray(c) && c.length === 3 && c.every(v => Number.isFinite(Number(v)))) slots[nameKey(k)] = c.map(v => Math.min(1, Math.max(0, Number(v)))); });
    const entry = { attr: String(spec.attr || 'color-wheel'), mode: spec.mode === 'preset' ? 'preset' : 'filter', slots, source: String(spec.source) };
    WHEELS[key] = (WHEELS[key] || []).filter(s => s.attr !== entry.attr).concat([entry]);
    return Object.keys(slots).length;
  }
  /* One channel's slot colour now, or null (no data, an open slot, a rotating wheel). A split position ("Color 1 +
     Color 2") shows both halves; drawn as their mean. */
  function slotNow(spec, rec, values) {
    const ch = channelOf(rec.profile, spec.attr); if (!ch) return null;
    const band = bandAt(ch, level(values && values[ch.attribute])); if (!band) return null;
    const parts = String(band.name || '').split(/\s*\+\s*/).map(p => (/^(open|white|null|no effect|no function)\b/i.test(p.trim()) ? [1, 1, 1] : spec.slots[nameKey(p)] || null));
    if (!parts.length || parts.some(p => !p) || parts.every(p => p[0] === 1 && p[1] === 1 && p[2] === 1)) return null;
    return { mode: spec.mode, rgb: [0, 1, 2].map(i => parts.reduce((t, p) => t + p[i], 0) / parts.length), slot: String(band.name || '') };
  }
  /* The colour the light's slots give it now: filters in a row multiply; a preset replaces the LED mix. */
  function colourFor(rec, values) {
    const specs = rec && WHEELS[rec.slug]; if (!specs) return null;
    let filter = null, preset = null; const names = [];
    specs.forEach(spec => {
      const s = slotNow(spec, rec, values); if (!s) return;
      names.push(s.slot);
      if (s.mode === 'preset') preset = s; else filter = filter ? { rgb: filter.rgb.map((v, i) => v * s.rgb[i]) } : s;
    });
    if (!preset && !filter) return null;
    const rgb = preset ? (filter ? preset.rgb.map((v, i) => v * filter.rgb[i]) : preset.rgb) : filter.rgb;
    return { mode: preset ? 'preset' : 'filter', rgb, slot: names.join(' + ') };
  }
  /* Where a light's slot colours come from, for the Lights panel. */
  const colourSources = rec => (rec && WHEELS[rec.slug] || []).map(s => s.source);
  /* An emitter's colour through the slot: a filter multiplies the light, a preset replaces the mix at its level. */
  function applyColour(filter, e) {
    if (!filter) return [e.r, e.g, e.b];
    if (filter.mode === 'preset') return filter.rgb.slice();
    return [e.r * filter.rgb[0], e.g * filter.rgb[1], e.b * filter.rgb[2]];
  }

  /* ------------------------------------------------------------------ words for the Lights panel */
  const span = (a, b) => (a === b ? deg(a) + '°' : `${deg(a)}° to ${deg(b)}°`);
  function opticWords(o) {
    if (o.zoom) { const z = o.zoom; return z.range ? `zoom ${span(z.range[0], z.range[1])}` : `beam ${span(z.beam[0], z.beam[1])}${z.field ? ` · field ${span(z.field[0], z.field[1])}` : ''}`; }
    if (o.frost) {
      const all = Object.values(o.frost.steps).concat(o.frost.sweep), beams = all.map(x => x.beam), fields = all.map(x => x.field).filter(x => x != null);
      return `beam ${span(Math.min(...beams), Math.max(...beams))}${fields.length ? ` · field ${span(Math.min(...fields), Math.max(...fields))}` : ''} by frost`;
    }
    return [o.beam != null ? `beam ${deg(o.beam)}°` : '', o.field != null ? `field ${deg(o.field)}°` : ''].filter(Boolean).join(' · ');
  }
  const sourceWords = entry => { const docs = new Set(entry.sources.map(s => s[0]).filter(d => d !== D)); return docs.has(L) ? 'ACME leaflet' : docs.has(U) ? 'ACME user manual' : 'ACME'; };
  /* The panel line: what ACME states for this product (and the option drawn). */
  function describe(rec, opts) {
    if (!rec) return '';
    if (!rec.entry) return `ACME states no beam angle in the papers on disk (${rec.unstated}): drawn with the Stage's generic angle.`;
    const e = rec.entry, o = opts || {};
    let main;
    if (e.options) {
      const chosen = optionOf(e, o.lens), list = e.options.list;
      main = `${e.options.label} ${chosen.name}${o.lens === chosen.name ? '' : ` (the first of ${list.length}; choose the one ${e.options.why})`}: ${opticWords(chosen)}`;
    } else main = opticWords(e);
    const parts = (e.sections || []).map(s => `${s.name || s.cells}: ${opticWords(s)}`);
    const dirNote = (e.zoom && e.zoom.dir === '') ? ' · the chart does not say which end DMX 0 is' : '';
    return `${main}${parts.length ? ' · ' + parts.join(' · ') : ''}${dirNote} (${sourceWords(e)})`;
  }
  /* The zoom readout: the beam (or zoom) angle at the light's zoom now, or '' where none is stated. */
  function zoomText(rec, values, opts) {
    const c = cone(rec, values, opts);
    return c && /zoom/.test(c.kind) && c.beam != null ? `${deg(c.beam)}°` : '';
  }
  function optionsOf(rec) { return rec && rec.entry && rec.entry.options ? { label: rec.entry.options.label, why: rec.entry.options.why, names: rec.entry.options.list.map(o => o.name) } : null; }

  const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  freeze(TABLE); freeze(UNSTATED);
  global.ShowaveStageOptics = Object.freeze({
    version: 'stage-optics-1', table: TABLE, unstated: UNSTATED, profileTable: PROFILE,
    slugOf, forProfile, cone, shape, describe, zoomText, optionsOf, colourFor, applyColour, setWheelColours, colourSources,
    get wheels() { return Object.keys(WHEELS); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
