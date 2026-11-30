/* SHOWAVE Forge: data.
   The kinds of value a port can carry, the node kinds that can be laid out, and the example patch.
   Forge (Preview) lays nodes out. It does not join them, save them or make a picture yet, so nothing in this file
   describes behaviour: the ports listed here are the ones drawn on a node, no more. */

/* ---- what a port carries: the name shown on the node and the colour of its dot ---- */
const FORGE_VALUES = {
  Trigger:          { label: 'Trigger',      color: '#c9c9c9' },
  Float:            { label: 'Number',       color: '#c9c9c9' },
  Int:              { label: 'Whole number', color: '#c9c9c9' },
  Bool:             { label: 'On / off',     color: '#c9c9c9' },
  String:           { label: 'Text',         color: '#c9c9c9' },
  Float2:           { label: 'Point',        color: '#e0c36a' },
  Float3:           { label: '3 numbers',    color: '#e0c36a' },
  Float4:           { label: '4 numbers',    color: '#e0c36a' },
  Color:            { label: 'Colour',       color: '#e0c36a' },
  Texture2dR:       { label: 'Mask',         color: '#6fbf5f' },
  Texture2dRgba:    { label: 'Picture',      color: '#6fbf5f' },
  Material:         { label: 'Material',     color: '#6fbf5f' },
  Procedural:       { label: 'Pattern',      color: '#6fbf5f' },
  Geometry2d:       { label: 'Shape',        color: '#6fa8dc' },
  Transformation2d: { label: 'Transform',    color: '#6fa8dc' },
  Mesh2d:           { label: 'Mesh',         color: '#6fa8dc' },
  Camera2d:         { label: 'Camera',       color: '#6fa8dc' },
  Box2d:            { label: 'Box',          color: '#6fa8dc' },
  Slice:            { label: 'Slice',        color: '#6fa8dc' },
  MIDI:             { label: 'MIDI',         color: '#c2559b' },
  OSC:              { label: 'OSC',          color: '#c2559b' },
  ResourceImage:    { label: 'Image file',   color: '#e07a3c' },
  ResourceVideo:    { label: 'Video file',   color: '#e07a3c' },
  ResourceIsf:      { label: 'Shader file',  color: '#e07a3c' },
  ResourceLut3d:    { label: 'Colour table', color: '#e07a3c' }
};

/* ---- node kinds, by group. `in` and `out` are the ports a node of the group is drawn with ---- */
const FORGE_GROUPS = [
  { group: 'Input',        color: '#6fbf5f', in: [],                          out: ['Float'],
    items: ['Float In', 'Int In', 'Bool In', 'Color In', 'Texture In', 'String In', 'Trigger In', 'Float2 In', 'Point In'] },
  { group: 'Output',       color: '#cf4a3f', in: ['Texture2dRgba'],           out: [],
    items: ['Texture Out', 'Float Out', 'Material Out'] },
  { group: 'Info',         color: '#8a8a8a', in: [],                          out: ['Float', 'Float'],
    items: ['Patch Info', 'Host Info', 'Transport Info'] },
  { group: 'Generator',    color: '#7d5ab5', in: ['Float'],                   out: ['Texture2dR'],
    items: ['Value Noise', 'Fractal Noise', 'Simplex Noise', 'Random', 'Gradient', 'Solid Color', 'Checkerboard'] },
  { group: 'Shape',        color: '#6fa8dc', in: ['Float', 'Float2'],         out: ['Geometry2d'],
    items: ['Circle', 'Rectangle', 'Hexagon', 'Triangle', 'Star', 'Cross', 'Chevron', 'Asterisk', 'Shape Merge', 'Shape Outline'] },
  { group: 'Mesh',         color: '#5b9bd5', in: ['Texture2dRgba'],           out: ['Mesh2d'],
    items: ['Mesh2d', 'Grid Mesh', 'Rasterize', 'UV Map', 'Instance Transform'] },
  { group: 'Texture',      color: '#4ecdc4', in: ['Texture2dRgba', 'Float'],  out: ['Texture2dRgba'],
    items: ['Texture Mix', 'Channel Pack', 'Channel Unpack', 'Texture Math', 'Resize', 'Bit Depth', 'Sample'] },
  { group: 'Math',         color: '#c9c9c9', in: ['Float', 'Float'],          out: ['Float'],
    items: ['Add', 'Subtract', 'Multiply', 'Divide', 'Modulo', 'Power', 'Clamp', 'Map Range', 'Abs', 'Min', 'Max', 'Round', 'Sin', 'Cos', 'Atan2', 'Mix', 'Smoothstep'] },
  { group: 'Control Flow', color: '#e0c36a', in: ['Float', 'Bool'],           out: ['Float'],
    items: ['Gate', 'Switch', 'If', 'Hold', 'Selector', 'Event Router', 'Circulate', 'MIDI Voices'] },
  { group: 'Animation',    color: '#ff9505', in: ['Float', 'Float'],          out: ['Float'],
    items: ['Sine Oscillator', 'Saw Oscillator', 'Triangle Oscillator', 'Square Oscillator', 'Timeline', 'Transport', 'Easing', 'Envelope', 'Delay'] },
  { group: 'Collection',   color: '#a29bfe', in: ['Float'],                   out: ['Float'],
    items: ['Collect', 'Access', 'Reorder', 'Compose', 'Split', 'Count'] },
  { group: 'String',       color: '#f4c780', in: ['String'],                  out: ['String'],
    items: ['Format', 'Concat', 'Search', 'Replace', 'Substring', 'To String'] },
  { group: 'Protocol',     color: '#c2559b', in: [],                          out: ['MIDI'],
    items: ['MIDI In', 'MIDI Out', 'OSC In', 'OSC Out', 'Spectrum In'] },
  { group: 'Resource',     color: '#e07a3c', in: [],                          out: ['ResourceImage'],
    items: ['Image', 'Video', 'ISF', 'LUT 3D'] },
  { group: 'Slice',        color: '#74b9ff', in: [],                          out: ['Slice'],
    items: ['Slice In', 'Slice Info', 'Slice Transform'] },
  { group: 'Utility',      color: '#8a8a8a', in: ['Float'],                   out: ['Float'],
    items: ['Comment', 'Print', 'Bypass', 'Null'] }
];

/* ---- node kinds whose ports differ from their group's ---- */
const FORGE_KIND_PORTS = {
  'Int In':       { out: ['Int'] },            'Bool In':      { out: ['Bool'] },
  'Color In':     { out: ['Color'] },          'Texture In':   { out: ['Texture2dRgba'] },
  'String In':    { out: ['String'] },         'Trigger In':   { out: ['Trigger'] },
  'Float2 In':    { out: ['Float2'] },         'Point In':     { out: ['Float2'] },
  'Float Out':    { in: ['Float'] },           'Material Out': { in: ['Material'] },
  'Texture Mix':  { in: ['Texture2dRgba', 'Texture2dRgba', 'Float'] },
  'MIDI Out':     { in: ['MIDI'], out: [] },   'OSC In':       { out: ['OSC'] },
  'OSC Out':      { in: ['OSC'], out: [] },    'Spectrum In':  { out: ['Float'] },
  'Video':        { out: ['ResourceVideo'] },  'ISF':          { out: ['ResourceIsf'] },
  'LUT 3D':       { out: ['ResourceLut3d'] },  'Comment':      { in: [], out: [] }
};

/* ---- colours a node can be given ---- */
const FORGE_COLORS = ['none', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#16a0a6', '#2f6db3', '#7d5ab5', '#c2559b'];

/* ---- the example patch shown when Forge opens: a small effect, laid out so that no cord runs behind a node ---- */
const FORGE_EXAMPLE = {
  name: 'Example patch',
  nodes: [
    { id: 1, kind: 'Texture In',      group: 'Input',     x: 30,  y: 46 },
    { id: 2, kind: 'Fractal Noise',   group: 'Generator', x: 30,  y: 126 },
    { id: 3, kind: 'Float In',        group: 'Input',     x: 30,  y: 236 },
    { id: 4, kind: 'Sine Oscillator', group: 'Animation', x: 30,  y: 316 },
    { id: 5, kind: 'Multiply',        group: 'Math',      x: 222, y: 268 },
    { id: 6, kind: 'Texture Mix',     group: 'Texture',   x: 404, y: 96 },
    { id: 7, kind: 'Texture Out',     group: 'Output',    x: 590, y: 112 }
  ],
  cords: [
    { from: 1, fo: 0, to: 6, ti: 0 }, { from: 2, fo: 0, to: 6, ti: 1 },
    { from: 3, fo: 0, to: 5, ti: 0 }, { from: 4, fo: 0, to: 5, ti: 1 },
    { from: 5, fo: 0, to: 6, ti: 2 }, { from: 6, fo: 0, to: 7, ti: 0 }
  ]
};
