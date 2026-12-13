/**
 * A one-staff song as another program would write it: MusicXML built from short bar
 * descriptions. Independent of the exporter, so a test can tell what the importer really reads.
 */

/** One bar. Notes are `pitch:beats`, with `~` after one that is tied to the next: `G4:2 A4:1~`. */
export interface MeasureXml {
  notes: string;
  /** Chord symbols by the index of the note they stand on, as root and kind: `D`, `Am` */
  chords?: Record<number, string>;
  /** Content of the left and the right bar line */
  left?: string;
  right?: string;
  /** For a bar whose number is not counted: a pickup, or the second half of a cut bar */
  implicit?: boolean;
}

const DIVISIONS = 4;

const TYPES: Record<number, string> = {
  0.5: '<type>eighth</type>',
  1: '<type>quarter</type>',
  1.5: '<type>quarter</type><dot/>',
  2: '<type>half</type>',
  3: '<type>half</type><dot/>',
  4: '<type>whole</type>',
};

const harmonyXml = (symbol: string): string => {
  const minor = symbol.endsWith('m');
  return `<harmony><root><root-step>${symbol[0]}</root-step></root><kind>${minor ? 'minor' : 'major'}</kind></harmony>`;
};

const barlineXml = (location: 'left' | 'right', content?: string): string => {
  if (!content) return '';
  const style = location === 'left' ? 'heavy-light' : 'light-heavy';
  const styleXml = content.includes('<repeat') ? `<bar-style>${style}</bar-style>` : '';
  return `<barline location="${location}">${styleXml}${content}</barline>`;
};

export const musicXmlSong = (
  { title, beats, fifths, mode }: { title: string; beats: number; fifths: number; mode: string },
  measures: MeasureXml[]
): string => {
  let number = 0;
  let cut = 0;
  let tied = false;
  const body = measures.map((measure, index) => {
    const label = !measure.implicit ? String(++number) : index === 0 ? '0' : `X${++cut}`;
    const notes = measure.notes.split(' ').map((text, n) => {
      const [, step, octave, length, tie] = /^([A-G])(\d):([\d.]+)(~?)$/.exec(text)!;
      const ties = [...(tied ? ['stop'] : []), ...(tie ? ['start'] : [])];
      tied = tie === '~';
      const chord = measure.chords?.[n];
      return `${chord ? harmonyXml(chord) : ''}<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${Number(length) * DIVISIONS}</duration>${ties
        .map((type) => `<tie type="${type}"/>`)
        .join('')}<voice>1</voice>${TYPES[Number(length)]}${
        ties.length
          ? `<notations>${ties.map((type) => `<tied type="${type}"/>`).join('')}</notations>`
          : ''
      }</note>`;
    });
    const attributes =
      index === 0
        ? `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${fifths}</fifths><mode>${mode}</mode></key><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction><sound tempo="84"/></direction>`
        : '';
    return `<measure number="${label}"${measure.implicit ? ' implicit="yes"' : ''}>${barlineXml('left', measure.left)}${attributes}${notes.join('')}${barlineXml('right', measure.right)}</measure>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>${title}</work-title></work><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list><part id="P1">
${body.join('\n')}
</part></score-partwise>`;
};
