/**
 * The genre aliases of the beets `lastgenre` plugin (`beetsplug/lastgenre/aliases.yaml`).
 * The beets MIT license applies to this data. See worker/genres/NOTICE.md.
 *
 * The entries, their order, the patterns, and the replacements are the same as in aliases.yaml.
 * Each entry is a replacement and the patterns that give it. A replacement can refer to a group of the pattern (`\1`).
 */
export const ALIASES: readonly (readonly [replacement: string, patterns: readonly string[]])[] = [
  // Ampersands / Delimiters
  ["drum and bass", [String.raw`d(rum)?[ &n/]*b(ass)?`]],
  ["r&b", [String.raw`r(hythm)?[ &n/]*b(lues)?`]],
  ["rock and roll", [String.raw`rock[- ‐'&n/]*roll`]],

  // Hyphenation
  [
    String.raw`\1-\2`,
    [
      String.raw`([ckj])[- ]*(pop)`,
      String.raw`(j)[- ]*(rock)`,
      String.raw`(post)[- ]*(\w+)`,
      String.raw`(g?lo)[- ]*(fi)`,
      String.raw`([pg])[- ]*(funk)`,
      String.raw`(synth)[- ]*(pop)`,
    ],
  ],
  ["avant-garde", [String.raw`avant[- ]*(garde?)?`]],

  // Adding space
  [
    String.raw`\1 \2`,
    [
      String.raw`(nu)[ -]*(disco|jazz|metal|soul)`,
      String.raw`(dark)[ -]*(wave)`,
      String.raw`(blues|folk|indie|gothic|progressive|alternative|punk)[ -]*(rock)`,
      String.raw`(ska)[ -]*(jazz)`,
      String.raw`(synth)[- ]*(funk)`,
      String.raw`(glitch|hip|trip)y?(?:[ -]*hip)?[ -]*(hop)`,
    ],
  ],

  // Removing delimiters
  [
    String.raw`\1\2`,
    [String.raw`(synth)[- ]*(wave)`, String.raw`(psy)[ -]*(trance)`, String.raw`(chill)[ -]*(out)`],
  ],

  // Old School spellings: old-school death metal, oldschool hip-hop, old-skool-jungle/-hardcore
  ["old school death metal", [String.raw`old[ -]*(?:school|skool)[ -]+death[ -]*metal`]],
  ["old school hip hop", [String.raw`old[ -]*(?:school|skool)[ -]+hip[ -]*hop`]],
  [String.raw`old school \1`, [String.raw`old[ -]*(?:school|skool)[ -]+(\w+)`]],

  // Terminology / Synonyms
  ["electronic", [String.raw`electronic music`]],
  ["world music", [String.raw`world`]],
  ["downtempo", [String.raw`down[ -]*beat`]],
  ["shoegaze", [String.raw`shoegaz(e?r?|ing)`]],
  ["footwork", [String.raw`(chicago )?footwork( music)?`]],
  ["juke", [String.raw`(chicago )?juke( music| house)?`]],

  // Compound genres
  ["alternative rock", [String.raw`alt[ -]*rock`]],
  // negative lookahead avoids matching 'gothic metal'
  ["gothic rock", [String.raw`goth(?!ic)([ -]*rock)?`]],
  // avoids matching 'progressive metal'
  ["progressive rock", [String.raw`prog([ -]*rock)?`]],
  ["punk rock", [String.raw`punk`]],
  // psy folk, psych-pop, psychedelic-rock, psychedelic soul, but not psychedelic (standalone)
  [String.raw`psychedelic \1`, [String.raw`psy(?:ch(?:edelic)?)?[ -]*(folk|pop|rock|soul)`]],
  ["dixieland", [String.raw`dixieland[ -]*jazz`]],
];
