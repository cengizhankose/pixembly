/**
 * Item icon templates, indexed by `Item.shape` (see `docs/WEB.md`). One char = one pixel of a 12x12 icon;
 * the outline is added around it, so the finished icon is 14x14.
 * Roles: a main, b light, c dark (the three item colours), h highlight, d shadow, '.' empty.
 */
export const ICON = 12;
export const ICON_OUT = ICON + 2;

export const SHAPE_NAMES = [
  'ore', 'chunk', 'log', 'fiber', 'ingot', 'plate', 'rod', 'pipe', 'screw', 'coil', 'gear', 'brick',
  'wall', 'plank', 'cloth', 'device', 'tank', 'crate', 'powder', 'pane', 'bottle', 'block',
  'engine', 'vehicle', 'frame', 'instrument', 'garment', 'wheel', 'lamp', 'clock', 'slag', 'boat',
] as const;

export const ROLE_CHARS = '.abchdo';
/** Role index as stored in the atlas red channel: 0 empty, 1 main, 2 light, 3 dark, 4 highlight, 5 shadow, 6 outline. */
export const roleIndex = (ch: string): number => Math.max(0, ROLE_CHARS.indexOf(ch));

function radial(cell: (dx: number, dy: number, r: number, angle: number) => string): string[] {
  const rows: string[] = [];
  for (let y = 0; y < ICON; y++) {
    let row = '';
    for (let x = 0; x < ICON; x++) {
      const dx = x - 5.5;
      const dy = y - 5.5;
      row += cell(dx, dy, Math.hypot(dx, dy), Math.atan2(dy, dx));
    }
    rows.push(row);
  }
  return rows;
}

const shade = (dy: number): string => (dy < -1.5 ? 'b' : dy > 1.5 ? 'c' : 'a');

const gear = radial((_dx, dy, r, angle) => {
  const tooth = Math.cos(8 * angle) > 0.1;
  const solid = r < 3.6 || (r < 5 && tooth);
  return !solid || r < 1.5 ? '.' : shade(dy);
});

const wheel = radial((dx, dy, r, angle) => {
  if (r >= 5.9) return '.';
  if (r >= 4.4) return dx + dy < -3 ? 'h' : shade(dy);
  if (r < 1.2) return 'd';
  if (r < 2) return 'b';
  return Math.abs(Math.sin(4 * angle)) < 0.3 ? 'c' : '.';
});

export const SHAPES: readonly (readonly string[])[] = [
  // 0 ore
  [
    '............',
    '............',
    '....bbbb....',
    '..bbbbabbb..',
    '.bbaabbbbcc.',
    '.bbaabbaacc.',
    '.bbbbbbaacc.',
    '.bcbaabbccc.',
    '..ccaacccc..',
    '...cccccc...',
    '............',
    '............',
  ],
  // 1 chunk
  [
    '............',
    '............',
    '.....bb.....',
    '...bbhab....',
    '..bbaaaab...',
    '..baaaaaacc.',
    '.baaaaaaacc.',
    '.aaaaaaaccc.',
    '.caaaaacccc.',
    '..cccccccc..',
    '............',
    '............',
  ],
  // 2 log
  [
    '............',
    '............',
    '............',
    '.aaaaaabbb..',
    '.aacaaabhcb.',
    '.aaaaaabccb.',
    '.acaaaabhcb.',
    '.cccccccbb..',
    '............',
    '............',
    '............',
    '............',
  ],
  // 3 fiber
  [
    '............',
    '............',
    '....hh......',
    '..hbbbbhh...',
    '.hbbbbbbbb..',
    '.bbbabbbbbb.',
    '.abbbbbabba.',
    '..aaabbaaa..',
    '....cccc....',
    '.....cc.....',
    '............',
    '............',
  ],
  // 4 ingot
  [
    '............',
    '............',
    '............',
    '...bbbbbbb..',
    '..bhhbbbbbc.',
    '.aaaaaaaaac.',
    '.aaaaaaaaac.',
    '.ccccccccc..',
    '............',
    '............',
    '............',
    '............',
  ],
  // 5 plate
  [
    '............',
    '............',
    '............',
    '.hbbbbbbbbb.',
    '.bcaaaaaaca.',
    '.baaaaaaaac.',
    '.baaaaaaaac.',
    '.bcaaaaaacc.',
    '.cccccccccc.',
    '............',
    '............',
    '............',
  ],
  // 6 rod
  [
    '............',
    '............',
    '........bbc.',
    '.......bac..',
    '......bac...',
    '.....bac....',
    '....bac.....',
    '...bac......',
    '..bac.......',
    '.bac........',
    '.cc.........',
    '............',
  ],
  // 7 pipe
  [
    '............',
    '............',
    '.c........c.',
    '.cbbbbbbbbc.',
    '.chhhhhhhhc.',
    '.caaaaaaaac.',
    '.caaaaaaaac.',
    '.cccccccccc.',
    '.c........c.',
    '............',
    '............',
    '............',
  ],
  // 8 screw
  [
    '............',
    '............',
    '...hbbbbb...',
    '...cccccc...',
    '.....ba.....',
    '.....ac.....',
    '.....ba.....',
    '.....ac.....',
    '.....ba.....',
    '......c.....',
    '............',
    '............',
  ],
  // 9 coil
  [
    '............',
    '............',
    '..dccccccd..',
    '...aaaaaa...',
    '...bbbbbb...',
    '...aaaaaa...',
    '...bbbbbb...',
    '...aaaaaa...',
    '...bbbbbb...',
    '..dccccccd..',
    '............',
    '............',
  ],
  // 10 gear
  gear,
  // 11 brick
  [
    '............',
    '............',
    '............',
    '............',
    '..hbbbbbbb..',
    '..baaaaaac..',
    '..baaaaaac..',
    '..baaaaaac..',
    '..cccccccc..',
    '............',
    '............',
    '............',
  ],
  // 12 wall
  [
    '............',
    '............',
    '.bbbbcbbbbb.',
    '.aaaacaaaaa.',
    '.cccccccccc.',
    '.bbcbbbbcbb.',
    '.aacaaaacaa.',
    '.cccccccccc.',
    '.bbbbcbbbbb.',
    '.aaaacaaaaa.',
    '............',
    '............',
  ],
  // 13 plank
  [
    '............',
    '............',
    '............',
    '............',
    '.hhbbbbbbbb.',
    '.aaaaacaaaa.',
    '.aacaaaaaaa.',
    '.cccccccccc.',
    '............',
    '............',
    '............',
    '............',
  ],
  // 14 cloth
  [
    '............',
    '............',
    '..hbbbbbbb..',
    '..baaaaaab..',
    '..baaaaaab..',
    '..bccccccb..',
    '..baaaaaab..',
    '..baaaaaab..',
    '..bccccccb..',
    '..cccccccc..',
    '............',
    '............',
  ],
  // 15 device
  [
    '............',
    '...cc.......',
    '...cc.......',
    '.bbbbbbbbbb.',
    '.baaaaaaaac.',
    '.bahbaaddac.',
    '.babbaaddac.',
    '.baaaaaaaac.',
    '.cccccccccc.',
    '.d.d....d.d.',
    '............',
    '............',
  ],
  // 16 tank
  [
    '............',
    '............',
    '..bbbbbbbb..',
    '.bhhhhhhhhb.',
    '.baaaaaaaac.',
    '.bacaacaaac.',
    '.baaaaaaaac.',
    '.cccccccccc.',
    '..cccccccc..',
    '............',
    '............',
    '............',
  ],
  // 17 crate
  [
    '............',
    '............',
    '.cccccccccc.',
    '.cbbbbbbbbc.',
    '.cbaaaaaabc.',
    '.cbaaaaaabc.',
    '.cbbbbbbbbc.',
    '.cbaaaaaabc.',
    '.cbaaaaaabc.',
    '.cccccccccc.',
    '............',
    '............',
  ],
  // 18 powder: a heap with loose grains
  [
    '............',
    '............',
    '............',
    '.....h...b..',
    '....hbb.....',
    '...hbbbb....',
    '..hbbabbb.b.',
    '..bbaabbab..',
    '.baaaaaaaac.',
    '.aacaaacaac.',
    '..cccccccc..',
    '............',
  ],
  // 19 pane: framed glass with a diagonal glint
  [
    '............',
    '.cccccccccc.',
    '.cbbbbbbbbc.',
    '.cbhaaaaadc.',
    '.cbahaaaadc.',
    '.cbaahaaadc.',
    '.cbaaahaadc.',
    '.cbaaaahadc.',
    '.cbaaaaahdc.',
    '.cddddddddc.',
    '.cccccccccc.',
    '............',
  ],
  // 20 bottle
  [
    '....dddd....',
    '.....bc.....',
    '.....bc.....',
    '....hbac....',
    '...hbaaac...',
    '..hbaaaaac..',
    '..hbaaaaac..',
    '..hcccccac..',
    '..hbbbbbac..',
    '..hbaaaaac..',
    '..baaaaaac..',
    '...cccccc...',
  ],
  // 21 block: a cube, light top, main left face, dark right face
  [
    '............',
    '.....hb.....',
    '...hhbbbb...',
    '.hbbbbbbbbb.',
    '.aabbbbbbcc.',
    '.aaaabbcccc.',
    '.aaaaaccccc.',
    '.aaaaaccccc.',
    '.aaaaaccccc.',
    '.aaaaaccccc.',
    '...aaaccc...',
    '.....ac.....',
  ],
  // 22 engine: upright boiler with a chimney, piston rod and flywheel
  [
    '.cc.........',
    '.bc.........',
    '.bc.........',
    'hbbbc.......',
    'baaac..ccc..',
    'bahac.c.b.c.',
    'baaacc..b..c',
    'bahaabbbabbc',
    'baaacc..b..c',
    'baaac.c.b.c.',
    'cccccc.ccc..',
    'dddddddddddd',
  ],
  // 23 vehicle: a locomotive
  [
    '............',
    '........hbbc',
    '.dd.....baac',
    '.bc.....bhac',
    '.bc.....baac',
    'hbbbbbbbbaac',
    'baaaaaaaaaac',
    'baaaaaaaaaac',
    'cccccccccccc',
    '.dd..dd..dd.',
    'dccddccddccd',
    '.dd..dd..dd.',
  ],
  // 24 frame: a braced girder square
  [
    '............',
    '.hbbbbbbbbb.',
    '.bh......ac.',
    '.b.h....a.c.',
    '.b..h..a..c.',
    '.b...ha...c.',
    '.b...ac...c.',
    '.b..a..c..c.',
    '.b.a....c.c.',
    '.ba......cc.',
    '.cccccccccc.',
    '............',
  ],
  // 25 instrument: a pressure gauge on its stem
  [
    '...cccccc...',
    '..cbbbbbbc..',
    '.cbhdhhdhbc.',
    '.cbhhhhhdbc.',
    '.cbdhhhdhbc.',
    '.cbhhhdhhbc.',
    '.cbhhaahhbc.',
    '.cbhhhhhhbc.',
    '..cbbbbbbc..',
    '...cccccc...',
    '.....aa.....',
    '....cccc....',
  ],
  // 26 garment: a buttoned coat
  [
    '...hbddbc...',
    '.hbbaaaaabc.',
    'hbbbaadaaabc',
    'baabaaaaaacc',
    'baabaadaaacc',
    'cccbaaaaaccc',
    '...baadac...',
    '...baaaac...',
    '...baadac...',
    '...baaaac...',
    '...baaaac...',
    '...cccccc...',
  ],
  // 27 wheel: spoked
  wheel,
  // 28 lamp: a lantern with its flame
  [
    '.....dd.....',
    '....d..d....',
    '...hbbbbc...',
    '..cccccccc..',
    '..chhhhhhc..',
    '..chhaahhc..',
    '..chabbahc..',
    '..chabbahc..',
    '..chhaahhc..',
    '..cccccccc..',
    '...baaaac...',
    '..cccccccc..',
  ],
  // 29 clock: a mantel clock with pendulum
  [
    '....hbbb....',
    '..hbbaaabc..',
    '.bbchhhhcbc.',
    '.bchhhdhhcc.',
    '.bchhhdhhcc.',
    '.bchhhddhcc.',
    '.bchhhhhhcc.',
    '.bbchhhhccc.',
    '.baaccccaac.',
    '.baaaddaaac.',
    '.cccccccccc.',
    '.dd......dd.',
  ],
  // 30 slag: a pitted, glassy puddle
  [
    '............',
    '............',
    '............',
    '....bb......',
    '..bbaab.ba..',
    '.baadaabaac.',
    '.aadaaadaac.',
    'caaaacaaaadc',
    'cadaaaadaacc',
    '.ccdccccdcc.',
    '..cc..ccc...',
    '............',
  ],
  // 31 boat: a paddle steamer
  [
    '............',
    '.......dd...',
    '.......bc...',
    '...hbbbbbc..',
    '...badadac..',
    '...baaaaac..',
    'hbbbbbbbbbbc',
    'baaaaaaaaaac',
    '.baadaadaac.',
    '..cccccccc..',
    '............',
    '............',
  ],
];

/** Shape index for anything out of range: the core may invent shapes this build does not know. */
export const shapeOf = (shape: number): readonly string[] =>
  SHAPES[Number.isInteger(shape) && shape >= 0 && shape < SHAPES.length ? shape : 0]!;
