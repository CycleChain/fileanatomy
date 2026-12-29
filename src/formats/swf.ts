import { adler32, by, concat, hx, inflate, INFLATE_MAX, reader } from '../core/bytes';
import { ENTRIES_MAX, held } from '../core/listing';
import type { ArchiveEntry, EntryData, Runs } from '../core/listing';
import { uncode } from '../core/lzma';
import { size } from '../core/model';
import type { Bit, Builder } from '../core/model';
import { SOUND, soundBits, soundName, VIDEO } from './flash';

/** Tags, ActionScript instructions and list items mapped one by one; the rest are one field. */
const MAX_RECORDS = 20_000;

/** FWS is plain, CWS packed with zlib, ZWS with LZMA. Three letters are little, so the version and the length must make sense and a zlib stream must open as one. */
export const swfMatch = (b: Uint8Array) =>
  b.length >= 8 && b[1] === 0x57 && b[2] === 0x53 && b[3]! > 0 && b[3]! < 0x80 && b[7]! < 0x20 &&
  (b[0] === 0x46 || (b[0] === 0x43 && (b.length < 10 || zlibOk(b))) || (b[0] === 0x5a && (b.length < 13 || b[12]! < 225)));
const zlibOk = (b: Uint8Array) => (b[8]! & 15) === 8 && ((b[8]! << 8) | b[9]!) % 31 === 0;

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

/** A RECT at `o`: 5 bits of width, then xmin, xmax, ymin and ymax as signed numbers of that width, padded to a byte. Null when it runs past `z`. */
function rectAt(b: Uint8Array, o: number, z: number) {
  if (o >= z) return null;
  const w = b[o]! >> 3;
  const n = Math.ceil((5 + 4 * w) / 8);
  if (o + n > z) return null;
  let p = 5;
  const v = [0, 0, 0, 0].map(() => {
    let x = 0;
    for (let i = 0; i < w; i++, p++) x = x * 2 + ((b[o + (p >> 3)]! >> (7 - (p & 7))) & 1);
    return w && x >= 2 ** (w - 1) ? x - 2 ** w : x;
  }) as [number, number, number, number];
  return { n, w, v };
}

interface Tag { o: number; code: number; /** Where its data starts and ends as written; the end may lie past the file. */ p: number; end: number }
/** The tag at `o`, or null when its header is cut. */
function tagAt(b: Uint8Array, o: number, z: number): Tag | null {
  if (o + 2 > z) return null;
  const x = u16(b, o);
  const long = (x & 63) === 63;
  if (long && o + 6 > z) return null;
  const p = o + (long ? 6 : 2);
  return { o, code: x >> 6, p, end: p + (long ? u32(b, o + 2) : x & 63) };
}

/** Where the tags of an uncompressed movie start; -1 when the header is cut. */
function bodyStart(b: Uint8Array, z: number) {
  const r = rectAt(b, 8, z);
  return r && 8 + r.n + 4 <= z ? 8 + r.n + 4 : -1;
}

/** Counts the tags of a movie: all of them, and the frames. */
function count(b: Uint8Array) {
  let tags = 0;
  let frames = 0;
  let p = bodyStart(b, b.length);
  for (let x; p >= 0 && (x = tagAt(b, p, b.length)) && x.end <= b.length; p = x.end) {
    tags++;
    if (x.code === 1) frames++;
    if (!x.code) break;
  }
  return { tags, frames };
}

interface Movie {
  /** The movie as an uncompressed SWF file. */
  m: Uint8Array;
  /** The packed data ended as it should, is damaged, or is larger than this page unpacks. */
  end: boolean;
  err: boolean;
  over: boolean;
  /** Packed bytes the data took. */
  used: number;
}
/** The map and the listing unpack the same file, so the result is kept as long as its bytes are. */
const movies = new WeakMap<Uint8Array, Movie | { m: null }>();
const headOf = (b: Uint8Array) => [0x46, ...b.subarray(1, 8)];
/** The LZMA data of a ZWS file: 4 bytes of packed length and 5 of properties come first. */
const lzmaRun = (b: Uint8Array): Runs[number] => [17, Math.max(0, Math.min(u32(b, 8), b.length - 17))];
/** Undoes the packing of a CWS or ZWS file; `m` is null when nothing comes out. */
function unpacked(b: Uint8Array) {
  const kept = movies.get(b);
  if (kept) return kept;
  let r: { out: Uint8Array; end: boolean; err: boolean; over?: boolean; used: number } | null = null;
  if (b[0] === 0x43 && b.length > 10 && zlibOk(b)) {
    r = inflate(b, 10, b.length, 'deflate', INFLATE_MAX);
    if (r) r = { ...r, over: !r.end && !r.err && r.out.length >= INFLATE_MAX };
  } else if (b[0] === 0x5a && b.length > 17 && b[12]! < 225) {
    const [o, n] = lzmaRun(b);
    const lzma = (size: number) => uncode([b.subarray(o, o + n)], [['030101', [...b.subarray(12, 17)]]], size);
    r = lzma(Math.max(0, u32(b, 4) - 8));
    // the length in the header may be what is wrong: an end marker in the data settles it
    if (!r?.end) {
      const x = lzma(-1);
      if (x?.end && !x.err) r = x;
    }
  }
  const x = r?.out.length ? { m: concat([Uint8Array.from(headOf(b)), r.out], 8 + r.out.length), end: r.end, err: r.err, over: !!r.over, used: r.used } : { m: null };
  movies.set(b, x);
  return x;
}

/** Flash before version 8 could write this in front of a JPEG: an end and a start marker the wrong way round. */
const wrongStart = (b: Uint8Array, o: number) => u32(b, o) === 0xd8ffd9ff;
const imageKind = (b: Uint8Array, o: number, z: number) => (o + 4 > z ? '' : u32(b, o) === 0x474e5089 ? 'png' : u32(b, o) === 0x38464947 ? 'gif' : u16(b, o) === 0xd8ff || wrongStart(b, o) ? 'jpg' : '');

/**
 * What a movie holds that is a file of its own. A packed movie has one entry, itself as an uncompressed SWF; that one lists its
 * JPEG, PNG and GIF images, MP3 sounds and embedded data. Null when there is nothing to list.
 */
export function swfEntries(b: Uint8Array): ArchiveEntry[] | null {
  if (!swfMatch(b)) return null;
  const file = (path: string, o: number, n: number, x: Pick<ArchiveEntry, 'data' | 'no'>): ArchiveEntry => ({ path, size: n, o, dir: false, ...x });
  if (b[0] !== 0x46) {
    const { m, ...x } = unpacked(b) as Movie;
    if (!m) return null;
    // what comes out whole counts more than the length in the header
    const n = x.end ? m.length : Math.max(u32(b, 4), m.length);
    const more: Partial<EntryData> = { head: headOf(b) };
    return [file('movie.swf', 8, n, b[0] === 0x43
      ? held(b, 'zlib', [[8, b.length - 8]], n, undefined, undefined, more)
      : held(b, 'lzma', [lzmaRun(b)], n, undefined, undefined, { ...more, coders: [['030101', [...b.subarray(12, 17)]]], full: n - 8 }))];
  }
  const z = u32(b, 4) < 8 ? b.length : Math.min(b.length, u32(b, 4));
  const out: ArchiveEntry[] = [];
  const add = (path: string, o: number, runs: Runs) => {
    const n = runs.reduce((a, r) => a + r[1], 0);
    out.push(file(path, o, n, held(b, 'stored', runs, n)));
  };
  let tables: Runs[number] | null = null;
  const stream: Runs = [];
  let mp3 = false;
  let first = 0;
  let p = bodyStart(b, z);
  for (let x; p >= 0 && out.length < ENTRIES_MAX && (x = tagAt(b, p, z)) && x.end <= z && x.code; p = x.end) {
    const { o, code, p: d, end } = x;
    const n = end - d;
    const skip = n >= 4 && wrongStart(b, d) ? 4 : 0;
    if (code === 8 && n > 4 + skip) tables = [d + skip, n - skip];
    else if ((code === 18 || code === 45) && n >= 4) mp3 = b[d + 1]! >> 4 === 2;
    // sample count and seek samples come before the frames
    else if (code === 19 && mp3 && n > 4 && stream.length <= 0xffff) (first ||= o), stream.push([d + 4, n - 4]);
    if (n < 6) continue;
    const id = u16(b, d);
    if (code === 6 || code === 21 || code === 35 || code === 90) {
      const at = d + (code === 35 ? 6 : code === 90 ? 8 : 2);
      const stop = code === 35 || code === 90 ? Math.min(end, at + u32(b, d + 2)) : end;
      const kind = imageKind(b, at, stop);
      const from = at + (kind === 'jpg' && wrongStart(b, at) ? 4 : 0);
      if (!kind || stop - from < 4) continue;
      // DefineBits shares one set of tables: joined without the end marker of the one and the start marker of the other
      if (code === 6 && tables && kind === 'jpg') add(`image-${id}.jpg`, o, [[tables[0], tables[1] - 2], [from + 2, stop - from - 2]]);
      else add(`image-${id}.${kind}`, o, [[from, stop - from]]);
    } else if (code === 14 && b[d + 2]! >> 4 === 2 && n > 9) add(`sound-${id}.mp3`, o, [[d + 9, n - 9]]);
    else if (code === 87 && n > 6) add(`data-${id}.bin`, o, [[d + 6, n - 6]]);
  }
  // one block a frame, and the header counts frames in 16 bits: more blocks than that are not a sound
  if (stream.length && stream.length <= 0xffff) add('stream.mp3', first, stream);
  return out.length ? out : null;
}

/** Instruction names of the ActionScript 1 and 2 bytecode, without "Action". */
const ACTIONS: Record<number, string> = Object.fromEntries((
  '04:NextFrame 05:PrevFrame 06:Play 07:Stop 08:ToggleQuality 09:StopSounds 0A:Add 0B:Subtract 0C:Multiply 0D:Divide 0E:Equals 0F:Less 10:And 11:Or 12:Not 13:StringEquals 14:StringLength 15:StringExtract 17:Pop 18:ToInteger ' +
  '1C:GetVariable 1D:SetVariable 20:SetTarget2 21:StringAdd 22:GetProperty 23:SetProperty 24:CloneSprite 25:RemoveSprite 26:Trace 27:StartDrag 28:EndDrag 29:StringLess 2A:Throw 2B:CastOp 2C:ImplementsOp 30:RandomNumber 31:MBStringLength ' +
  '32:CharToAscii 33:AsciiToChar 34:GetTime 35:MBStringExtract 36:MBCharToAscii 37:MBAsciiToChar 3A:Delete 3B:Delete2 3C:DefineLocal 3D:CallFunction 3E:Return 3F:Modulo 40:NewObject 41:DefineLocal2 42:InitArray 43:InitObject 44:TypeOf ' +
  '45:TargetPath 46:Enumerate 47:Add2 48:Less2 49:Equals2 4A:ToNumber 4B:ToString 4C:PushDuplicate 4D:StackSwap 4E:GetMember 4F:SetMember 50:Increment 51:Decrement 52:CallMethod 53:NewMethod 54:InstanceOf 55:Enumerate2 60:BitAnd 61:BitOr ' +
  '62:BitXor 63:BitLShift 64:BitRShift 65:BitURShift 66:StrictEquals 67:Greater 68:StringGreater 69:Extends 81:GotoFrame 83:GetURL 87:StoreRegister 88:ConstantPool 8A:WaitForFrame 8B:SetTarget 8C:GoToLabel 8D:WaitForFrame2 ' +
  '8E:DefineFunction2 8F:Try 94:With 96:Push 99:Jump 9A:GetURL2 9B:DefineFunction 9D:If 9E:Call 9F:GotoFrame2'
).split(' ').map((x) => [parseInt(x, 16), x.slice(3)]));

/** Tag codes: name and what the tag does. */
const names = (t: Builder['t']): Record<number, [name: string, desc: string]> => ({
  0: ['End', t('Closes the movie or a sprite.', 'Filmi ya da bir sprite’ı kapatır.')],
  1: ['ShowFrame', t('Shows the frame built so far and ends it.', 'O ana dek kurulan kareyi gösterir ve bitirir.')],
  2: ['DefineShape', t('A vector shape: fills, lines and edges.', 'Vektör şekil: dolgular, çizgiler ve kenarlar.')],
  4: ['PlaceObject', t('Puts a character on the stage (first version).', 'Bir karakteri sahneye koyar (ilk sürüm).')],
  5: ['RemoveObject', t('Takes a character off the stage.', 'Bir karakteri sahneden kaldırır.')],
  6: ['DefineBits', t('A JPEG image whose tables are in the JPEGTables tag.', 'Tabloları JPEGTables etiketinde duran bir JPEG resmi.')],
  7: ['DefineButton', t('A button and its actions (first version).', 'Bir düğme ve komutları (ilk sürüm).')],
  8: ['JPEGTables', t('The tables that all DefineBits images share.', 'Bütün DefineBits resimlerinin paylaştığı tablolar.')],
  9: ['SetBackgroundColor', t('The colour of the stage.', 'Sahnenin rengi.')],
  10: ['DefineFont', t('Glyph outlines of a font (first version).', 'Bir yazı tipinin glif çizimleri (ilk sürüm).')],
  11: ['DefineText', t('Static text.', 'Sabit metin.')],
  12: ['DoAction', t('ActionScript 1 or 2 bytecode, run when the frame is shown.', 'Kare gösterilince çalışan ActionScript 1 ya da 2 bytecode’u.')],
  13: ['DefineFontInfo', t('Name and character codes of a DefineFont font.', 'DefineFont yazı tipinin adı ve karakter kodları.')],
  14: ['DefineSound', t('A sound that plays on an event.', 'Bir olayla çalan ses.')],
  15: ['StartSound', t('Starts or stops a sound.', 'Bir sesi başlatır ya da durdurur.')],
  17: ['DefineButtonSound', t('Sounds of a button.', 'Bir düğmenin sesleri.')],
  18: ['SoundStreamHead', t('Format of the sound that streams with the frames.', 'Karelerle birlikte akan sesin biçimi.')],
  19: ['SoundStreamBlock', t('Streaming sound for one frame.', 'Tek karelik akış sesi.')],
  20: ['DefineBitsLossless', t('A bitmap packed with zlib.', 'zlib ile sıkıştırılmış bitmap.')],
  21: ['DefineBitsJPEG2', t('A whole JPEG, PNG or GIF image.', 'Bütün bir JPEG, PNG ya da GIF resmi.')],
  22: ['DefineShape2', t('A shape with more than 255 styles.', '255’ten çok stili olabilen şekil.')],
  23: ['DefineButtonCxform', t('Colour transform of a button.', 'Bir düğmenin renk dönüşümü.')],
  24: ['Protect', t('Asks editors not to import the movie.', 'Düzenleyicilerden filmi içe aktarmamalarını ister.')],
  26: ['PlaceObject2', t('Puts a character on the stage or changes one that is there.', 'Bir karakteri sahneye koyar ya da oradakini değiştirir.')],
  28: ['RemoveObject2', t('Takes whatever is at a depth off the stage.', 'Bir derinlikte ne varsa sahneden kaldırır.')],
  32: ['DefineShape3', t('A shape with transparent colours.', 'Saydam renkli şekil.')],
  33: ['DefineText2', t('Static text with transparent colours.', 'Saydam renkli sabit metin.')],
  34: ['DefineButton2', t('A button with actions for each event.', 'Her olay için komutu olan düğme.')],
  35: ['DefineBitsJPEG3', t('A JPEG image with a separate alpha channel.', 'Alfa kanalı ayrı duran JPEG resmi.')],
  36: ['DefineBitsLossless2', t('A zlib-packed bitmap with transparency.', 'zlib ile sıkıştırılmış, saydamlıklı bitmap.')],
  37: ['DefineEditText', t('A text field a program or a person can change.', 'Programın ya da kişinin değiştirebildiği metin alanı.')],
  39: ['DefineSprite', t('A movie inside the movie, with its own timeline.', 'Film içinde film; kendi zaman çizelgesi vardır.')],
  41: ['ProductInfo', t('The compiler and its version. Written by Flex tools; the specification leaves it out.', 'Derleyici ve sürümü. Flex araçları yazar; belirtim bunu anmaz.')],
  43: ['FrameLabel', t('A name for this frame.', 'Bu karenin adı.')],
  45: ['SoundStreamHead2', t('Format of the streaming sound, any codec.', 'Akış sesinin biçimi; her codec olabilir.')],
  46: ['DefineMorphShape', t('A start and an end shape to blend between.', 'Arasında geçiş yapılacak bir başlangıç ve bir bitiş şekli.')],
  48: ['DefineFont2', t('A font with names, codes and metrics.', 'Adı, kodları ve ölçüleri olan yazı tipi.')],
  56: ['ExportAssets', t('Names under which other movies can import characters.', 'Diğer filmlerin karakterleri içe aktarabileceği adlar.')],
  57: ['ImportAssets', t('Takes characters from another movie.', 'Karakterleri başka bir filmden alır.')],
  58: ['EnableDebugger', t('Allows debugging with a password (version 5).', 'Parolayla hata ayıklamaya izin verir (sürüm 5).')],
  59: ['DoInitAction', t('Actions that run once, before a sprite is first used.', 'Bir sprite ilk kez kullanılmadan önce bir kez çalışan komutlar.')],
  60: ['DefineVideoStream', t('Size and codec of a video.', 'Bir videonun boyutu ve codec’i.')],
  61: ['VideoFrame', t('One frame of a video.', 'Bir videonun tek karesi.')],
  62: ['DefineFontInfo2', t('DefineFontInfo with a language code.', 'Dil kodlu DefineFontInfo.')],
  63: ['DebugID', t('Ties the movie to its debug file. The specification leaves it out.', 'Filmi hata ayıklama dosyasına bağlar. Belirtim bunu anmaz.')],
  64: ['EnableDebugger2', t('Allows debugging with a password (version 6 and up).', 'Parolayla hata ayıklamaya izin verir (sürüm 6 ve üstü).')],
  65: ['ScriptLimits', t('How deep and how long a script may run.', 'Bir betiğin ne kadar derine inip ne kadar süreceği.')],
  66: ['SetTabIndex', t('Place of an object in the tab order.', 'Bir nesnenin sekme sırasındaki yeri.')],
  69: ['FileAttributes', t('Flags for the whole movie, first tag from version 8 on.', 'Filmin tamamına ait bayraklar; sürüm 8’den beri ilk etiket.')],
  70: ['PlaceObject3', t('PlaceObject2 with filters, blend modes and class names.', 'Filtreli, karışım kipli ve sınıf adlı PlaceObject2.')],
  71: ['ImportAssets2', t('ImportAssets for version 8 and up.', 'Sürüm 8 ve üstü için ImportAssets.')],
  72: ['DoABC (raw)', t('ActionScript 3 bytecode without flags and name. The specification leaves it out.', 'Bayraksız ve adsız ActionScript 3 bytecode’u. Belirtim bunu anmaz.')],
  73: ['DefineFontAlignZones', t('Alignment hints for sharper small text.', 'Küçük metni netleştiren hizalama ipuçları.')],
  74: ['CSMTextSettings', t('Anti-aliasing settings of a text.', 'Bir metnin kenar yumuşatma ayarları.')],
  75: ['DefineFont3', t('DefineFont2 at 20 times the resolution.', '20 kat çözünürlüklü DefineFont2.')],
  76: ['SymbolClass', t('Ties characters to ActionScript 3 classes; ID 0 is the main class.', 'Karakterleri ActionScript 3 sınıflarına bağlar; 0 numara ana sınıftır.')],
  77: ['Metadata', t('XML about the movie.', 'Film hakkında XML.')],
  78: ['DefineScalingGrid', t('Which part of a sprite stretches when it is scaled.', 'Bir sprite ölçeklenince hangi kısmının esneyeceği.')],
  82: ['DoABC', t('ActionScript 3 bytecode.', 'ActionScript 3 bytecode’u.')],
  83: ['DefineShape4', t('A shape with line joins and caps.', 'Çizgi birleşimleri ve uçları olan şekil.')],
  84: ['DefineMorphShape2', t('DefineMorphShape with the line styles of DefineShape4.', 'DefineShape4’ün çizgi stilleriyle DefineMorphShape.')],
  86: ['DefineSceneAndFrameLabelData', t('Names of the scenes and labelled frames.', 'Sahnelerin ve etiketli karelerin adları.')],
  87: ['DefineBinaryData', t('Any file embedded in the program.', 'Programa gömülü herhangi bir dosya.')],
  88: ['DefineFontName', t('Name and copyright of a font.', 'Bir yazı tipinin adı ve telif hakkı.')],
  89: ['StartSound2', t('Starts a sound by its class name.', 'Bir sesi sınıf adıyla başlatır.')],
  90: ['DefineBitsJPEG4', t('DefineBitsJPEG3 with a deblocking filter.', 'Blok giderme filtreli DefineBitsJPEG3.')],
  91: ['DefineFont4', t('An OpenType font with CFF outlines.', 'CFF çizimli OpenType yazı tipi.')],
  93: ['EnableTelemetry', t('Lets a profiler read detailed timings.', 'Bir profil aracının ayrıntılı süreleri okumasına izin verir.')],
  94: ['PlaceObject4', t('PlaceObject3 with data at the end. The specification leaves it out.', 'Sonunda veri olan PlaceObject3. Belirtim bunu anmaz.')],
});

export function swf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const r = reader(b, true);
  const T = names(t);
  const pack = b[0] === 0x43 ? 'zlib' : b[0] === 0x5a ? 'LZMA' : '';

  B.group(t('Header', 'Başlık'));
  B.add(0, 3, 'sig', t('Signature', 'İmza'), r.str(0, 3), t('FWS is an uncompressed movie; CWS packs everything after the first 8 bytes with zlib, ZWS with LZMA.', 'FWS sıkıştırılmamış filmdir; CWS ilk 8 byte’tan sonrasını zlib ile, ZWS ise LZMA ile sıkıştırır.'));
  if (len < 8) {
    if (len > 3) B.add(3, len - 3, 'hdr', t('Truncated header', 'Kesik başlık'), by(len - 3), t('The version and the file length follow the signature; the file ends inside them.', 'İmzanın ardından sürüm ve dosya uzunluğu gelir; dosya onların içinde bitiyor.'));
    return B.short(len);
  }
  const ver = b[3]!;
  const min = pack === 'zlib' ? 6 : pack ? 13 : 1;
  B.add(3, 1, 'hdr', t('SWF version', 'SWF sürümü'), ver, t('Which Flash Player the movie needs. zlib packing came with version 6, LZMA with version 13.', 'Filmin hangi Flash Player’a gerek duyduğu. zlib sıkıştırması sürüm 6’yla, LZMA sürüm 13’le geldi.'));
  if (ver < min) B.bad('warn');
  const total = u32(b, 4);
  const x = pack ? unpacked(b) : null;
  B.add(4, 4, 'len', t('File length', 'Dosya uzunluğu'), by(total) + (x?.m && x.end && x.m.length !== total ? t(` · ${x.m.length} came out`, ` · ${x.m.length} çıktı`) : ''), pack ? t('Length of the whole movie once unpacked, these 8 bytes included.', 'Filmin açıldıktan sonraki toplam uzunluğu; bu 8 byte dahil.') : t('Length of the whole file, header included.', 'Başlık dahil dosyanın tamamının uzunluğu.'));
  if (pack ? x?.m && x.end && x.m.length !== total : total < 8) B.bad(pack ? 'warn' : false);
  else if (!pack && total > len) B.bad(true);
  B.step(0, 8, t(
    `Read 8 bytes: ${r.str(0, 3)} says the movie is ${pack ? `packed with ${pack}` : 'not compressed'}, then comes version ${ver} and the length ${pack ? 'after unpacking' : 'of the file'}, ${size(t, total)}, little-endian.`,
    `8 byte oku: ${r.str(0, 3)} filmin ${pack ? `${pack} ile sıkıştırıldığını` : 'sıkıştırılmadığını'} söyler; ardından sürüm ${ver} ve ${pack ? 'açıldıktan sonraki uzunluk' : 'dosyanın uzunluğu'}, ${size(t, total)}, little-endian olarak gelir.`,
  ));

  if (pack) return packed(b, B, pack, x as Movie);

  // ---- an uncompressed movie
  const z = total < 8 ? len : Math.min(total, len);
  const trailing = (o: number) => {
    if (o >= len) return;
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(o, len - o, 'dat', t('Trailing data', 'Sondaki veri'), by(len - o), t('Bytes after the end of the movie.', 'Filmin bitişinden sonraki byte’lar.'));
    B.trailing();
  };
  const px = (v: number) => String(+(v / 20).toFixed(2));
  const rectSay = ([x0, x1, y0, y1]: number[]) => `${px(x1! - x0!)} × ${px(y1! - y0!)} px${x0 || y0 ? t(` from ${px(x0!)}, ${px(y0!)}`, `, başlangıç ${px(x0!)}, ${px(y0!)}`) : ''}`;
  const frame = rectAt(b, 8, z);
  if (!frame || 8 + frame.n + 4 > z) {
    if (z > 8) B.add(8, z - 8, 'hdr', t('Truncated header', 'Kesik başlık'), by(z - 8), t('The picture size, the frame rate and the frame count do not fit.', 'Görüntü boyutu, kare hızı ve kare sayısı sığmıyor.'));
    B.short(len);
    return trailing(z);
  }
  let p = B.add(8, frame.n, 'hdr', t('Frame size', 'Kare boyutu'), rectSay(frame.v), t('A RECT: 5 bits say how wide the numbers are, then come xmin, xmax, ymin and ymax in that many bits each. The unit is a twip, a twentieth of a pixel.', 'Bir RECT: 5 bit sayıların kaç bitlik olduğunu söyler, ardından her biri o kadar bitle xmin, xmax, ymin ve ymax gelir. Birim twip’tir, yani pikselin yirmide biri.'));
  B.step(8, frame.n, t(
    `Read the picture size bit by bit. The first 5 bits give ${frame.w}: each of the four numbers after them takes ${frame.w} bits. They are ${frame.v.join(', ')} twips; a twip is 1/20 of a pixel, so the stage is ${rectSay(frame.v)}.`,
    `Görüntü boyutunu bit bit oku. İlk 5 bit ${frame.w} verir: ardından gelen dört sayının her biri ${frame.w} bittir. Sayılar ${frame.v.join(', ')} twip; twip pikselin 1/20’si olduğundan sahne ${rectSay(frame.v)}.`,
  ));
  const fps = +(u16(b, p) / 256).toFixed(3);
  const frames = u16(b, p + 2);
  B.add(p, 2, 'hdr', t('Frame rate', 'Kare hızı'), fps + t(' fps', ' kare/sn'), t('Fixed-point 8.8: the second byte is the whole number, the first the fraction.', '8.8 sabit noktalı: ikinci byte tam sayı, birinci byte kesirdir.'));
  B.add(p + 2, 2, 'hdr', t('Frame count', 'Kare sayısı'), frames, t('How many ShowFrame tags the main timeline has.', 'Ana zaman çizelgesinde kaç ShowFrame etiketi olduğu.'));
  B.step(p, 4, t(`Read the frame rate, ${fps} per second, and the frame count, ${frames}. After them the file is nothing but tags.`, `Kare hızını, saniyede ${fps}, ve kare sayısını, ${frames}, oku. Bundan sonra dosyada yalnızca etiketler vardır.`));
  p += 4;

  let records = 0;
  let ended = false;
  const first = p;
  const seen = new Set<string>();
  const once = (key: string, o: number, n: number, en: string, tr: string) => {
    if (!seen.has(key)) B.step(o, n, t(en, tr));
    seen.add(key);
  };

  /** Maps the data of one tag, from `o` to `z`; what no field takes is one field at the end. */
  const body = (code: number, o: number, z: number, depth: number) => {
    let p = o;
    let ok = true;
    /** A little-endian number of 1, 2 or 4 bytes; 0 once the data has run out. */
    const num = (n: 1 | 2 | 4, name: string, desc = '', say: (x: number) => unknown = String, k: 'hdr' | 'len' = 'hdr') => {
      if (!ok || p + n > z) return (ok = false), 0;
      const x = n === 1 ? b[p]! : n === 2 ? u16(b, p) : u32(b, p);
      p = B.add(p, n, k, name, say(x), desc);
      return x;
    };
    const str = (name: string, desc = '') => {
      if (!ok || p >= z) return (ok = false), '';
      const e = p + b.subarray(p, z).indexOf(0);
      const whole = e >= p;
      const s = r.utf(p, (whole ? e : z) - p);
      p = B.add(p, (whole ? e + 1 : z) - p, 'str', name, s, desc);
      if (!whole) B.bad('warn');
      return s;
    };
    const rect = (name: string) => {
      const x = ok ? rectAt(b, p, z) : null;
      if (!x) return void (ok = false);
      p = B.add(p, x.n, 'hdr', name, rectSay(x.v), t('A RECT in twips, like the frame size in the header.', 'Başlıktaki kare boyutu gibi twip cinsinden bir RECT.'));
    };
    const rest = (name: string, desc = '', to = z) => {
      if (p < to) p = B.add(p, to - p, 'dat', name, by(to - p), desc);
    };
    /** 1 to 5 bytes, 7 bits each, low bits first. */
    const varint = (name: string, desc = '') => {
      let x = 0;
      let n = 0;
      while (ok && n < 5) {
        if (p + n >= z) return (ok = false), 0;
        x += (b[p + n]! & 127) * 2 ** (7 * n);
        if (b[p + n++]! < 128) break;
      }
      if (!ok) return 0;
      p = B.add(p, n, 'len', name, x, desc);
      return x;
    };
    const id = (name = t('Character ID', 'Karakter numarası')) => num(2, name, t('Other tags use this number to point at the object.', 'Diğer etiketler nesneyi bu numarayla gösterir.'));
    /** Pairs of a character ID and a name. */
    const pairs = (what: string) => {
      const n = num(2, t('Count', 'Sayı'), '', String, 'len');
      for (let i = 0; i < n && ok && p < z && records < MAX_RECORDS; i++, records++) {
        id();
        str(what);
      }
    };
    const image = (to: number) => {
      const kind = imageKind(b, p, to);
      rest(kind ? t(`${kind === 'jpg' ? 'JPEG' : kind.toUpperCase()} image`, `${kind === 'jpg' ? 'JPEG' : kind.toUpperCase()} resmi`) : t('Image data', 'Resim verisi'), kind === 'jpg' && wrongStart(b, p) ? t('Starts with FF D9 FF D8, an end and a start marker the wrong way round, which writers before SWF 8 could leave there.', 'FF D9 FF D8 ile, yani ters sırada bir bitiş ve bir başlangıç işaretiyle başlıyor; SWF 8’den önceki yazıcılar bunu bırakabiliyordu.') : kind ? t('A whole image file.', 'Bütün bir resim dosyası.') : '', to);
    };
    const abc = () => {
      if (ok && p + 4 <= z) {
        const at = p;
        const minor = num(2, t('ABC minor version', 'ABC alt sürümü'));
        const major = num(2, t('ABC major version', 'ABC ana sürümü'), t('Usually 46. The constant pool follows.', 'Genellikle 46’dır. Ardından sabit havuzu gelir.'));
        once('abc', at, 4, `The bytecode has a header of its own: ABC version ${major}.${minor}. The ActionScript 3 virtual machine reads the rest: constants, methods, classes and instructions.`, `Bytecode’un kendi başlığı var: ABC sürümü ${major}.${minor}. Kalanını ActionScript 3 sanal makinesi okur: sabitler, yöntemler, sınıflar ve komutlar.`);
      }
      rest(t('ActionScript 3 bytecode', 'ActionScript 3 bytecode’u'), t('Constant pool, methods, classes and scripts of the AVM2.', 'AVM2’nin sabit havuzu, yöntemleri, sınıfları ve betikleri.'));
    };
    const actions = () => {
      for (; p < z && records < MAX_RECORDS; records++) {
        const c = b[p]!;
        if (!c) {
          p = B.add(p, 1, 'hdr', t('End of actions', 'Komutların sonu'), 0);
          break;
        }
        const n = c < 128 ? 1 : p + 3 <= z ? 3 + u16(b, p + 1) : z - p;
        const name = ACTIONS[c] ? 'Action' + ACTIONS[c] : t(`Unknown action ${hx(c)}`, `Bilinmeyen komut ${hx(c)}`);
        if (p + n > z) break;
        const text = c === 0x83 || c === 0x8b || c === 0x8c ? r.utf(p + 3, n - 3).split('\0').filter(Boolean).map((s) => `"${s}"`).join(', ') : c === 0x81 && n === 5 ? t(`frame ${u16(b, p + 3) + 1}`, `${u16(b, p + 3) + 1}. kare`) : c < 128 ? '' : by(n - 3);
        if (c === 0x83) once('url', p, n, `Run an action: ActionGetURL opens ${text}. Instructions from 80 up carry a 16-bit length and their operands; those below are a single byte.`, `Bir komutu çalıştır: ActionGetURL ${text} adresini açar. 80 ve üstü komutlar 16 bitlik uzunluk ve işlenen taşır; altındakiler tek byte’tır.`);
        p = B.add(p, n, 'dat', name, text, t(`Opcode ${hx(c)}${c < 128 ? ', one byte: the operands are on the stack' : ', a 16-bit length, then the operands'}.`, `İşlem kodu ${hx(c)}${c < 128 ? ', tek byte: işlenenler yığındadır' : ', 16 bitlik uzunluk, ardından işlenenler'}.`));
      }
      rest(t('More actions', 'Diğer komutlar'));
    };
    const sound = () => {
      const x = num(1, t('Sound format', 'Ses biçimi'), t('Codec, sample rate, sample size and channels, the same byte as in an FLV audio tag.', 'Codec, örnekleme hızı, örnek boyutu ve kanal sayısı; FLV ses etiketindeki byte’ın aynısı.'), (x) => soundName(t, x));
      if (ok) B.bits(soundBits(t));
      return x >> 4;
    };
    const seek = () => num(2, t('Samples to skip', 'Atlanacak örnek'), t('MP3 only: decoder delay at the start of the sound.', 'Yalnızca MP3: sesin başındaki çözücü gecikmesi.'), (x) => (x << 16) >> 16);

    switch (code) {
      case 9: {
        if (p + 3 > z) break;
        const rgb = '#' + [0, 1, 2].map((i) => b[p + i]!.toString(16).padStart(2, '0')).join('').toUpperCase();
        once('bg', p, 3, `Paint the stage in the background colour, ${rgb}.`, `Sahneyi arka plan rengiyle boya: ${rgb}.`);
        p = B.add(p, 3, 'dat', t('Background colour', 'Arka plan rengi'), rgb, t('Red, green and blue, one byte each.', 'Kırmızı, yeşil ve mavi; birer byte.'));
        break;
      }
      case 69: {
        const spec: Bit[] = [
          { at: 0, name: t('Network access when run locally', 'Yerelde çalışırken ağ erişimi') }, { at: 2, name: t('Not kept in the cross-domain cache', 'Alanlar arası önbellekte tutulmaz') },
          { at: 3, name: 'ActionScript 3' }, { at: 4, name: t('Has metadata', 'Meta veri var') }, { at: 5, name: t('Compositing on the GPU', 'GPU’da birleştirme') }, { at: 6, name: t('Direct drawing to the screen', 'Ekrana doğrudan çizim') },
        ];
        const at = p;
        const x = num(4, t('Attributes', 'Öznitelikler'), t('Flags that must come first in movies of version 8 and up.', 'Sürüm 8 ve üstü filmlerde ilk sırada gelmesi gereken bayraklar.'), (x) => spec.filter((s) => x & (1 << s.at)).map((s) => s.name).join(', ') || t('none set', 'hiçbiri açık değil'));
        if (!ok) break;
        B.bits(spec);
        once('attr', at, 4, `Look at bit 3 of the attributes: it is ${x & 8 ? 'set, so the code is ActionScript 3 and runs in the newer virtual machine' : 'not set, so any code is ActionScript 1 or 2'}.`, `Özniteliklerin 3. bitine bak: ${x & 8 ? 'açık; yani kod ActionScript 3’tür ve yeni sanal makinede çalışır' : 'kapalı; yani kod varsa ActionScript 1 ya da 2’dir'}.`);
        break;
      }
      case 77: str(t('Metadata (XML)', 'Meta veri (XML)'), t('XMP: title, description and the program that made the movie. The player ignores it.', 'XMP: başlık, açıklama ve filmi üreten program. Oynatıcı bunu yok sayar.')); break;
      case 43:
        str(t('Frame label', 'Kare etiketi'));
        if (p < z) num(1, t('Named anchor', 'Adlı bağlantı noktası'), t('1 lets the address bar jump to this frame with #label.', '1, adres çubuğundan #etiket ile bu kareye gidilmesini sağlar.'));
        break;
      case 64: num(2, t('Reserved', 'Ayrılmış')); // falls through
      case 24: case 58: if (p < z) str(t('Password hash (MD5)', 'Parola özeti (MD5)')); break;
      case 56: pairs(t('Export name', 'Dışa aktarma adı')); break;
      case 76: pairs(t('Class name', 'Sınıf adı')); break;
      case 57: case 71:
        str('URL', t('The movie the objects come from.', 'Nesnelerin geldiği film.'));
        if (code === 71) num(1, t('Reserved', 'Ayrılmış')), num(1, t('Reserved', 'Ayrılmış'));
        pairs(t('Import name', 'İçe aktarma adı'));
        break;
      case 86:
        for (const [a, c, d] of [[t('Scene count', 'Sahne sayısı'), t('First frame of the scene', 'Sahnenin ilk karesi'), t('Scene name', 'Sahne adı')], [t('Label count', 'Etiket sayısı'), t('Labelled frame', 'Etiketli kare'), t('Frame label', 'Kare etiketi')]] as const) {
          const n = varint(a, t('A number in 7-bit groups: 1 byte below 128.', '7 bitlik gruplar hâlinde sayı: 128’in altında 1 byte.'));
          for (let i = 0; i < n && ok && p < z && records < MAX_RECORDS; i++, records++) varint(c), str(d);
        }
        break;
      case 65: num(2, t('Recursion limit', 'Özyineleme sınırı')); num(2, t('Script timeout', 'Betik zaman aşımı'), '', (x) => x + ' s'); break;
      case 66: num(2, t('Depth', 'Derinlik')); num(2, t('Tab index', 'Sekme sırası')); break;
      case 93: num(2, t('Reserved', 'Ayrılmış')); rest(t('Password hash (SHA-256)', 'Parola özeti (SHA-256)')); break;
      case 41:
        if (z - p !== 26) break;
        num(4, t('Product', 'Ürün'), '', (x) => (x === 3 ? '3 (Adobe Flex)' : x)); num(4, t('Edition', 'Sürüm türü'));
        num(1, t('Major version', 'Ana sürüm')); num(1, t('Minor version', 'Alt sürüm'));
        p = B.add(p, 8, 'hdr', t('Build', 'Derleme'), r.big(p));
        p = B.add(p, 8, 'hdr', t('Compiled at', 'Derlenme zamanı'), r.big(p) <= 8640000000000000n ? new Date(Number(r.big(p))).toISOString() : t('not a usable date', 'kullanılabilir bir tarih değil'), t('Milliseconds since 1970.', '1970’ten bu yana geçen milisaniye.'));
        break;
      case 59: id(t('Sprite ID', 'Sprite numarası')); // falls through
      case 12: if (ok) actions(); break;
      case 82:
        num(4, t('Flags', 'Bayraklar'), t('1: only parse now, run when a class is first needed.', '1: şimdi yalnızca ayrıştır, bir sınıf gerektiğinde çalıştır.'));
        str(t('Name', 'Ad')); // falls through
      case 72: abc(); break;
      case 39: {
        id(t('Sprite ID', 'Sprite numarası'));
        num(2, t('Frame count', 'Kare sayısı'));
        if (ok && !depth) p = tags(p, z, 1);
        break;
      }
      case 8: rest(t('JPEG tables', 'JPEG tabloları'), t('Quantisation and Huffman tables shared by every DefineBits image.', 'Bütün DefineBits resimlerinin paylaştığı nicemleme ve Huffman tabloları.')); break;
      case 6: case 21: id(); if (ok) image(z); break;
      case 35: case 90: {
        id();
        const n = num(4, t('Image length', 'Resim uzunluğu'), t('The alpha channel starts after this many bytes.', 'Alfa kanalı bu kadar byte’tan sonra başlar.'), by, 'len');
        if (ok && p + n > z) B.bad();
        if (code === 90) num(2, t('Deblocking', 'Blok giderme'), t('Filter strength, fixed-point 8.8.', 'Filtre gücü, 8.8 sabit noktalı.'), (x) => +(x / 256).toFixed(3));
        if (ok) image(Math.min(z, p + n));
        rest(t('Alpha channel (zlib)', 'Alfa kanalı (zlib)'), t('One byte of opacity per pixel, which JPEG itself cannot hold.', 'Piksel başına bir byte opaklık; JPEG bunu kendisi tutamaz.'));
        break;
      }
      case 20: case 36: {
        id();
        const f = num(1, t('Bitmap format', 'Bitmap biçimi'), '', (x) => ({ 3: t('3 (8-bit, palette)', '3 (8 bit, paletli)'), 4: '4 (15 bit RGB)', 5: code === 36 ? '5 (32 bit ARGB)' : '5 (24 bit RGB)' })[x] ?? x);
        num(2, t('Width', 'Genişlik'), '', (x) => x + ' px');
        num(2, t('Height', 'Yükseklik'), '', (x) => x + ' px');
        if (f === 3) num(1, t('Colours in the palette', 'Paletteki renk'), t('Stored as one less.', 'Bir eksiği saklanır.'), (x) => x + 1);
        if (ok) rest(t('Pixels (zlib)', 'Pikseller (zlib)'), t('Rows from top to bottom, each padded to 4 bytes, packed with zlib.', 'Yukarıdan aşağıya satırlar; her biri 4 byte’a tamamlanır ve zlib ile sıkıştırılır.'));
        break;
      }
      case 14: {
        id(t('Sound ID', 'Ses numarası'));
        const f = sound();
        num(4, t('Sample count', 'Örnek sayısı'), t('Per channel.', 'Kanal başına.'));
        if (f === 2) seek();
        if (ok) rest(t('Sound data', 'Ses verisi'), f === 2 ? t('MP3 frames, as in an .mp3 file.', '.mp3 dosyasındaki gibi MP3 kareleri.') : '');
        break;
      }
      case 18: case 45: {
        num(1, t('Playback format', 'Çalma biçimi'), t('Advice for the player; it may ignore it.', 'Oynatıcıya öneri; yok sayabilir.'), (x) => soundName(t, x & 15).slice(SOUND(t)[0]!.length + 2));
        const f = sound();
        num(2, t('Samples per block', 'Blok başına örnek'));
        if (f === 2 && p < z) seek();
        break;
      }
      case 19: rest(t('Stream sound data', 'Akış sesi verisi'), t('The sound of one frame, in the format that SoundStreamHead gives.', 'Tek karenin sesi; biçimini SoundStreamHead verir.')); break;
      case 15: id(t('Sound ID', 'Ses numarası')); rest(t('Playback options', 'Çalma seçenekleri')); break;
      case 89: str(t('Class name', 'Sınıf adı')); rest(t('Playback options', 'Çalma seçenekleri')); break;
      case 60:
        id(); num(2, t('Frame count', 'Kare sayısı')); num(2, t('Width', 'Genişlik'), '', (x) => x + ' px'); num(2, t('Height', 'Yükseklik'), '', (x) => x + ' px');
        num(1, t('Smoothing and deblocking', 'Yumuşatma ve blok giderme')); num(1, 'Codec', '', (x) => VIDEO(t)[x] ?? x);
        break;
      case 61: id(t('Video stream ID', 'Video akışı numarası')); num(2, t('Frame number', 'Kare numarası')); if (ok) rest(t('Compressed video frame', 'Sıkıştırılmış video karesi')); break;
      case 87: id(); num(4, t('Reserved', 'Ayrılmış')); if (ok) rest(t('Embedded data', 'Gömülü veri'), t('Any file the program carries with it.', 'Programın yanında taşıdığı herhangi bir dosya.')); break;
      case 2: case 22: case 32: case 83: case 46: case 84:
        id(); rect(t('Bounds', 'Sınırlar'));
        if (ok) rest(t('Fills, lines and edges', 'Dolgular, çizgiler ve kenarlar'), t('Fill and line styles, then a bit stream of moves, straight edges and curves.', 'Dolgu ve çizgi stilleri, ardından taşıma, düz kenar ve eğrilerden oluşan bir bit akışı.'));
        break;
      case 11: case 33: case 37: id(); rect(t('Bounds', 'Sınırlar')); if (ok) rest(t('Text data', 'Metin verisi')); break;
      case 78: id(); rect(t('Middle cell of the grid', 'Izgaranın orta hücresi')); break;
      case 10: case 13: case 62: case 73: case 74: id(t('Font or text ID', 'Yazı tipi ya da metin numarası')); break;
      case 48: case 75: {
        id(t('Font ID', 'Yazı tipi numarası'));
        num(1, t('Font flags', 'Yazı tipi bayrakları'));
        if (ok) B.bits([{ at: 0, name: t('Bold', 'Kalın') }, { at: 1, name: t('Italic', 'İtalik') }, { at: 2, name: t('16-bit codes', '16 bitlik kodlar') }, { at: 3, name: t('32-bit offsets', '32 bitlik konumlar') }, { at: 4, name: 'ANSI' }, { at: 5, name: t('Small text', 'Küçük metin') }, { at: 6, name: 'Shift-JIS' }, { at: 7, name: t('Has layout', 'Yerleşim bilgisi var') }]);
        num(1, t('Language', 'Dil'));
        const n = num(1, t('Name length', 'Ad uzunluğu'), '', by, 'len');
        if (ok && p + n <= z && n) p = B.add(p, n, 'str', t('Font name', 'Yazı tipi adı'), r.utf(p, n).replace(/\0+$/, ''));
        num(2, t('Glyph count', 'Glif sayısı'));
        if (ok) rest(t('Glyph outlines and metrics', 'Glif çizimleri ve ölçüleri'));
        break;
      }
      case 88: id(t('Font ID', 'Yazı tipi numarası')); str(t('Font name', 'Yazı tipi adı')); str(t('Copyright', 'Telif hakkı')); break;
      case 91:
        id(t('Font ID', 'Yazı tipi numarası')); num(1, t('Font flags', 'Yazı tipi bayrakları')); str(t('Font name', 'Yazı tipi adı'));
        rest(t('CFF font', 'CFF yazı tipi'), t('An OpenType font with CFF outlines.', 'CFF çizimli bir OpenType yazı tipi.'));
        break;
      case 7: case 17: case 23: case 34: id(t('Button ID', 'Düğme numarası')); if (ok) rest(t('Button data', 'Düğme verisi')); break;
      case 4: case 5: id(); num(2, t('Depth', 'Derinlik')); if (ok) rest(t('Position and colour', 'Konum ve renk')); break;
      case 28: num(2, t('Depth', 'Derinlik')); break;
      case 26: case 70: case 94: {
        const spec: Bit[] = [
          { at: 0, name: t('Moves what is at this depth', 'Bu derinliktekini taşır') }, { at: 1, name: t('Has a character', 'Karakter var') }, { at: 2, name: t('Has a matrix', 'Matris var') }, { at: 3, name: t('Has a colour transform', 'Renk dönüşümü var') },
          { at: 4, name: t('Has a ratio', 'Oran var') }, { at: 5, name: t('Has a name', 'Ad var') }, { at: 6, name: t('Has a clip depth', 'Kırpma derinliği var') }, { at: 7, name: t('Has event actions', 'Olay komutları var') },
        ];
        const at = p;
        const f = num(1, t('Placement flags', 'Yerleştirme bayrakları'), t('Which of the optional parts follow.', 'Hangi isteğe bağlı kısımların geldiği.'), (x) => spec.filter((s) => x & (1 << s.at)).map((s) => s.name).join(', ') || t('none', 'yok'));
        if (ok) B.bits(spec);
        const more = code === 26 ? 0 : num(1, t('More placement flags', 'Diğer yerleştirme bayrakları'), t('Filters, blend mode, bitmap cache, class name, image, visibility and background.', 'Filtreler, karışım kipi, bitmap önbelleği, sınıf adı, resim, görünürlük ve arka plan.'), hx);
        const depthNo = num(2, t('Depth', 'Derinlik'), t('Stacking order: higher depths cover lower ones.', 'Yığın sırası: yüksek derinlikler alçakları örter.'));
        // a class name stands before the ID, and writers disagree on when
        const c = f & 2 && !(more & 0x18) ? id() : 0;
        if (ok && c) once('place', at, p - at, `Put character ${c} on the stage at depth ${depthNo}. The flags say which optional parts follow: position, colour, name.`, `${c} numaralı karakteri ${depthNo} derinliğinde sahneye koy. Bayraklar hangi isteğe bağlı kısımların geldiğini söyler: konum, renk, ad.`);
        if (ok) rest(t('Position and other parts', 'Konum ve diğer kısımlar'), t('In flag order: matrix, colour transform, ratio, name, clip depth.', 'Bayrak sırasıyla: matris, renk dönüşümü, oran, ad, kırpma derinliği.'));
        break;
      }
    }
    if (p < z) {
      const bad = !ok;
      rest(bad ? t('Truncated data', 'Kesik veri') : t('Tag data', 'Etiket verisi'), bad ? t('The tag is shorter than its layout needs.', 'Etiket, düzeninin gerektirdiğinden kısa.') : '');
    }
  };

  /** Maps the tags from `p` to `z` and returns where they end; the inner ones of a sprite have depth 1. */
  const tags = (p: number, z: number, depth: number): number => {
    let frame = 1;
    let shown = '';
    while (p < z) {
      const x = tagAt(b, p, z);
      const group = x?.code === 0 ? t('End', 'Son') : t(`Frame ${frame}`, `Kare ${frame}`);
      if (!depth && group !== shown) B.group((shown = group));
      if (records >= MAX_RECORDS) {
        if (!depth) B.group(t('More tags', 'Diğer etiketler'));
        B.add(p, z - p, 'dat', t('More tags', 'Diğer etiketler'), by(z - p), t(`Only the first ${MAX_RECORDS} records are mapped one by one.`, `Yalnızca ilk ${MAX_RECORDS} kayıt tek tek gösterilir.`));
        ended = true;
        return z;
      }
      records++;
      if (!x) {
        B.add(p, z - p, 'hdr', t('Truncated tag', 'Kesik etiket'), by(z - p));
        return z;
      }
      const [name, desc] = T[x.code] ?? [t('Unknown tag', 'Bilinmeyen etiket'), t('Players skip tags they do not know: the length says where the next one starts.', 'Oynatıcılar bilmedikleri etiketleri atlar: uzunluk sonrakinin nerede başladığını söyler.')];
      const long = x.p - p === 6;
      const n = x.end - x.p;
      B.add(p, 2, 'hdr', t('Tag code and length', 'Etiket kodu ve uzunluğu'), `${name} (${x.code}) · ${long ? t('long form', 'uzun biçim') : by(n)}`, desc);
      // a tag may leave its sprite or the stated length of the movie without leaving the file
      const past = x.end > len ? true : 'error';
      if (x.end > z && !long) B.bad(past);
      if (long) {
        B.add(p + 2, 4, 'len', t('Long length', 'Uzun boyut'), by(n), t('Follows when the 6-bit length is 63.', '6 bitlik uzunluk 63 olduğunda gelir.'));
        if (x.end > z) B.bad(past);
      }
      once('tag', p, x.p - p, `Read a tag header: the 16-bit number ${hx(u16(b, p))}. Its high 10 bits are the code, ${x.code} (${name}), and its low 6 bits the length, ${long ? `63, which means that a 32-bit length follows: ${n}` : n}.`, `Bir etiket başlığı oku: 16 bitlik ${hx(u16(b, p))} sayısı. Yüksek 10 biti kod, ${x.code} (${name}); düşük 6 biti uzunluktur, ${long ? `63, yani ardından 32 bitlik uzunluk gelir: ${n}` : n}.`);
      if (long && x.o !== first) once('long', p, 6, `${name} uses the long form, which every tag of 63 bytes or more needs: the 6-bit length is 63, and a 32-bit length follows, ${n}.`, `${name} uzun biçimi kullanıyor; 63 byte ve üstü her etikete bu gerekir: 6 bitlik uzunluk 63’tür, ardından 32 bitlik uzunluk gelir: ${n}.`);
      if (x.code === 1 && !depth) once('show', p, 2, 'ShowFrame ends the frame: draw everything placed so far, run the actions, wait for the next frame time and go on.', 'ShowFrame kareyi bitirir: o ana dek yerleştirilen her şeyi çiz, komutları çalıştır, sonraki kare zamanını bekle ve sürdür.');
      body(x.code, x.p, Math.min(x.end, z), depth);
      if (x.end > z) return z;
      p = x.end;
      if (x.code === 1) frame++;
      if (!x.code) {
        if (!depth) {
          ended = true;
          B.step(x.o, x.p - x.o, t('The End tag, code 0 and length 0, closes the movie.', 'Kodu ve uzunluğu 0 olan End etiketi filmi kapatır.'));
        }
        return p;
      }
    }
    return p;
  };
  p = tags(p, z, 0);
  if (p < z) {
    B.group(t('After the End tag', 'End etiketinden sonrası'));
    B.add(p, z - p, 'dat', t('Data after the End tag', 'End etiketinden sonraki veri'), by(z - p), t('Inside the file length, but no player reads past the End tag.', 'Dosya uzunluğunun içinde, ama hiçbir oynatıcı End etiketinin ötesini okumaz.'));
    B.trailing();
  }
  // players play a movie without its End tag to the last whole frame
  if (total > len) B.short(len);
  else if (!ended) B.short(z, true);
  trailing(z);
}

/** The packed body of a CWS or ZWS file: one field, checked by unpacking it. */
function packed(b: Uint8Array, B: Builder, pack: string, x: Movie | { m: null }) {
  const { t } = B;
  const len = b.length;
  const zlib = pack === 'zlib';
  B.group(t('Packed movie', 'Sıkıştırılmış film'));
  const start = zlib ? 10 : 17;
  if (len < start) {
    B.add(8, len - 8, 'dat', t('Truncated data', 'Kesik veri'), by(len - 8));
    return B.short(len);
  }
  const n = zlib ? 0 : u32(b, 8);
  if (zlib) {
    B.add(8, 2, 'hdr', t('zlib header', 'zlib başlığı'), zlibOk(b) ? 'Deflate' : t('not valid', 'geçerli değil'), t('Method and window size; 78 DA, 78 9C and 78 01 are common.', 'Yöntem ve pencere boyutu; 78 DA, 78 9C ve 78 01 yaygındır.'));
    if (!zlibOk(b)) B.bad('error');
  } else {
    B.add(8, 4, 'len', t('Packed length', 'Sıkıştırılmış uzunluk'), by(n), t('Bytes of LZMA data after the properties. The specification leaves this field out.', 'Özelliklerden sonraki LZMA verisinin boyutu. Belirtim bu alanı anmaz.'));
    if (17 + n > len) B.bad(true);
    const d = u32(b, 13);
    B.add(12, 5, 'hdr', t('LZMA properties', 'LZMA özellikleri'), t(`${hx(b[12]!)}, dictionary ${by(d)}`, `${hx(b[12]!)}, sözlük ${by(d)}`), t('lc, lp and pb in one byte and the dictionary size, as in an .lzma file. The 8-byte size of that format is left out.', 'Tek byte’ta lc, lp ve pb ile sözlük boyutu; .lzma dosyasındaki gibi. O biçimin 8 byte’lık boyutu burada yoktur.'));
    if (b[12]! >= 225) B.bad('error');
  }
  const m = x.m;
  const frame = m && rectAt(m, 8, m.length);
  const info = m && count(m);
  const what = frame && info ? t(
    `${+((frame.v[1] - frame.v[0]) / 20).toFixed(2)} × ${+((frame.v[3] - frame.v[2]) / 20).toFixed(2)} px, ${info.frames} ${info.frames === 1 ? 'frame' : 'frames'}, ${info.tags} ${info.tags === 1 ? 'tag' : 'tags'}`,
    `${+((frame.v[1] - frame.v[0]) / 20).toFixed(2)} × ${+((frame.v[3] - frame.v[2]) / 20).toFixed(2)} px, ${info.frames} kare, ${info.tags} etiket`,
  ) : '';
  const end = !zlib ? Math.min(len, 17 + n) : m && x.end ? 10 + x.used : len;
  const said = !m ? t('could not be unpacked', 'açılamadı')
    : x.over ? t('unpacks to more than 64 MB', 'açılınca 64 MB’ı aşıyor')
    : x.end ? t(`unpacks to ${by(m.length - 8)}: ${what}`, `açılınca ${by(m.length - 8)}: ${what}`)
    : x.err ? t(`DAMAGED after ${by(m.length - 8)}`, `${by(m.length - 8)} sonrası BOZUK`) : t(`cut after ${by(m.length - 8)}`, `${by(m.length - 8)} sonrası kesik`);
  B.add(start, end - start, 'dat', zlib ? t('Deflate data', 'Deflate verisi') : t('LZMA data', 'LZMA verisi'), `${by(end - start)} · ${said}`, t('The frame size, the frame rate and every tag are in here. The Contents tab opens the unpacked movie with a field for each of them.', 'Kare boyutu, kare hızı ve bütün etiketler bunun içindedir. İçerik sekmesi açılmış filmi, her biri için ayrı alanla açar.'));
  const cut = zlib ? !!m && !x.end && !x.err && !x.over : 17 + n > len;
  if (!cut && (!m || x.err || (!x.end && !x.over))) B.bad('error');
  if (cut) B.short(len);
  B.step(8, start - 8, zlib ? t('Skip the 2-byte zlib header and start inflating: everything after the first 8 bytes is one zlib stream.', '2 byte’lık zlib başlığını geç ve açmaya başla: ilk 8 byte’tan sonrası tek bir zlib akışıdır.') : t(`Read the packed length, ${n}, and the 5 LZMA property bytes. The decoder needs them before the first byte of data.`, `Sıkıştırılmış uzunluğu, ${n}, ve 5 LZMA özellik byte’ını oku. Çözücü ilk veri byte’ından önce bunlara gerek duyar.`));
  B.step(start, end - start, m && x.end ? t(
    `Unpack ${size(t, end - start)} into ${size(t, m.length - 8)}. Put the first 8 bytes in front, with F instead of ${zlib ? 'C' : 'Z'}, and it is an ordinary FWS movie: ${what}.`,
    `${size(t, end - start)} açılınca ${size(t, m.length - 8)} çıkar. Önüne ilk 8 byte, ${zlib ? 'C' : 'Z'} yerine F ile konunca sıradan bir FWS filmi olur: ${what}.`,
  ) : t('Unpack the data. It does not come out whole, so a player shows the frames it got, or nothing.', 'Veriyi aç. Tamamı çıkmıyor; bu yüzden oynatıcı eline geçen kareleri gösterir ya da hiçbir şey göstermez.'));
  let p = end;
  if (zlib && m && x.end) {
    if (p + 4 > len) {
      if (p < len) B.add(p, len - p, 'chk', 'Adler-32', t('cut', 'kesik'));
      return B.short(len);
    }
    const [is, want] = [adler32(m.subarray(8)), ((b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!) >>> 0];
    B.add(p, 4, 'chk', 'Adler-32', hx(want) + (is === want ? t(' · valid', ' · geçerli') : t(` · INVALID, expected ${hx(is)}`, ` · GEÇERSİZ, beklenen ${hx(is)}`)), t('Checksum of the unpacked bytes, big-endian: the only one a SWF file has.', 'Açılmış byte’ların sağlaması, big-endian: SWF dosyasındaki tek sağlama.'));
    if (is !== want) B.bad();
    B.step(p, 4, t(`Compare the Adler-32 checksum of what came out with the stored one: ${is === want ? 'they match' : 'they differ, so the data is damaged'}.`, `Çıkanın Adler-32 sağlamasını saklı olanla karşılaştır: ${is === want ? 'uyuşuyor' : 'uyuşmuyor; yani veri bozuk'}.`));
    p += 4;
  }
  if (p < len) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, len - p, 'dat', t('Trailing data', 'Sondaki veri'), by(len - p), t('Bytes after the packed movie.', 'Sıkıştırılmış filmden sonraki byte’lar.'));
    B.trailing();
  }
}
