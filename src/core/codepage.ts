import { CP437 } from './listing';

// Text in the code pages that old files name by number. TextDecoder knows the Windows pages and a few others;
// the DOS pages it lacks have a table of bytes 0x80 to 0xFF here.

const LABEL: Record<number, string> = {
  866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 10007: 'x-mac-cyrillic', 65001: 'utf-8',
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [1250 + i, `windows-${1250 + i}`])),
};
const patch = (d: Record<number, string>) => Array.from(CP437, (c, i) => d[i + 128] ?? c).join('');
const TABLE: Record<number, string> = {
  437: CP437,
  737: 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψ░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀ωάέήϊίόύϋώΆΈΉΊΌΎΏ±≥≤ΪΫ÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
  852: 'ÇüéâäůćçłëŐőîŹÄĆÉĹĺôöĽľŚśÖÜŤťŁ×čáíóúĄąŽžĘę¬źČş«»░▒▓│┤ÁÂĚŞ╣║╗╝Żż┐└┴┬├─┼Ăă╚╔╩╦╠═╬¤đĐĎËďŇÍÎě┘┌█▄ŢŮ▀ÓßÔŃńňŠšŔÚŕŰýÝţ´\u00ad˝˛ˇ˘§÷¸°¨˙űŘř■\u00a0',
  857: 'ÇüéâäàåçêëèïîıÄÅÉæÆôöòûùİÖÜø£ØŞşáíóúñÑĞğ¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ºªÊËÈ\ufffdÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµ\ufffd×ÚÛÙìÿ¯´\u00ad±\ufffd¾¶§÷¸°¨·¹³²■\u00a0',
  861: patch({ 0x8b: 'Ð', 0x8c: 'ð', 0x8d: 'Þ', 0x95: 'þ', 0x97: 'Ý', 0x98: 'ý', 0x9b: 'ø', 0x9d: 'Ø', 0xa4: 'Á', 0xa5: 'Í', 0xa6: 'Ó', 0xa7: 'Ú' }),
  865: patch({ 0x9b: 'ø', 0x9d: 'Ø', 0xaf: '¤' }),
  620: patch({ 0x86: 'ą', 0x8d: 'ć', 0x8f: 'Ą', 0x90: 'Ę', 0x91: 'ę', 0x92: 'ł', 0x95: 'Ć', 0x98: 'Ś', 0x9c: 'Ł', 0x9e: 'ś', 0xa0: 'Ź', 0xa1: 'Ż', 0xa3: 'Ó', 0xa4: 'ń', 0xa5: 'Ń', 0xa6: 'ź', 0xa7: 'ż' }),
};

const ascii = (s: Uint8Array) => s.every((c) => c < 128);
/** Valid UTF-8 with a character outside ASCII; a fixed-width field may cut its last character. */
const isUtf8 = (s: Uint8Array) => {
  try {
    return /[^\0-\x7f]/.test(new TextDecoder('utf-8', { fatal: true }).decode(s, { stream: true }));
  } catch {
    return false;
  }
};

export interface CodePage {
  /** False when no code page is named or this site has no table for it. */
  known: boolean;
  text(s: Uint8Array): string;
  /** The encoding assumed for `s` when the code page is not known; '' when nothing was assumed. */
  assumed(s: Uint8Array): '' | 'UTF-8' | 'Windows-1252';
}

/** The decoder of code page `cp`. With one it does not know, text outside ASCII is read as UTF-8 when it is valid, else as Windows-1252, and `assumed` says so. */
export function codePage(cp: number): CodePage {
  const table = Object.hasOwn(TABLE, cp) ? TABLE[cp] : undefined;
  const label = Object.hasOwn(LABEL, cp) ? LABEL[cp] : undefined;
  const dec = label ? new TextDecoder(label) : undefined;
  const known = !!(table || dec);
  const assumed = (s: Uint8Array) => (known || ascii(s) ? '' : isUtf8(s) ? 'UTF-8' : 'Windows-1252');
  return {
    known,
    assumed,
    text: (s) => {
      if (table) return Array.from(s, (c) => (c < 128 ? String.fromCharCode(c) : table[c - 128])).join('');
      return (dec ?? new TextDecoder(assumed(s) === 'Windows-1252' ? 'windows-1252' : 'utf-8')).decode(s);
    },
  };
}
