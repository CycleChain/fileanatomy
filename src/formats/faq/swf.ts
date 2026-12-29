import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a SWF file from its bytes?', 'Bir SWF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'The first three bytes are FWS (46 57 53), CWS (43 57 53) or ZWS (5A 57 53). The fourth is the SWF version and the next four the length of the uncompressed movie, little-endian.',
      'İlk üç byte FWS (46 57 53), CWS (43 57 53) ya da ZWS’dir (5A 57 53). Dördüncü byte SWF sürümü, sonraki dört byte ise sıkıştırılmamış filmin uzunluğudur (little-endian).',
    ),
  },
  {
    q: t('What do FWS, CWS and ZWS mean?', 'FWS, CWS ve ZWS ne anlama gelir?'),
    a: t(
      'They say how the movie is packed. FWS is plain. CWS, from version 6 on, packs everything after the first 8 bytes with zlib. ZWS, from version 13 on, uses LZMA and puts a packed length and 5 property bytes before the data.',
      'Filmin nasıl sıkıştırıldığını söylerler. FWS sıkıştırılmamıştır. Sürüm 6 ile gelen CWS ilk 8 byte’tan sonrasını zlib ile sıkıştırır. Sürüm 13 ile gelen ZWS ise LZMA kullanır ve verinin önüne sıkıştırılmış uzunluk ile 5 özellik byte’ı koyar.',
    ),
  },
  {
    q: t('How do I open a SWF file today?', 'Bugün bir SWF dosyasını nasıl açarım?'),
    a: t(
      'Adobe ended Flash Player on 31 December 2020 and browsers no longer run it. Ruffle, an open-source emulator, plays many movies in the browser and on the desktop. This page does not run a movie: it shows its bytes and opens the files inside.',
      'Adobe, Flash Player desteğini 31 Aralık 2020’de bitirdi ve tarayıcılar onu artık çalıştırmıyor. Açık kaynaklı Ruffle öykünücüsü birçok filmi tarayıcıda ve masaüstünde oynatır. Bu sayfa filmi çalıştırmaz: byte’larını gösterir ve içindeki dosyaları açar.',
    ),
  },
  {
    q: t('How do I see the images and sounds inside a SWF file?', 'Bir SWF dosyasının içindeki resim ve sesleri nasıl görürüm?'),
    a: t(
      'Open it here and go to the Contents tab. A CWS or ZWS file first shows the unpacked movie; open that one and the tab lists its JPEG, PNG and GIF images, MP3 sounds and embedded files. Vector shapes and zlib-packed bitmaps have no file format of their own, so they are not in the list. To save everything as files, use a tool such as JPEXS Free Flash Decompiler.',
      'Dosyayı burada açıp İçerik sekmesine geçin. CWS ya da ZWS dosyası önce açılmış filmi gösterir; onu açınca sekme JPEG, PNG ve GIF resimlerini, MP3 seslerini ve gömülü dosyaları listeler. Vektör şekillerin ve zlib ile sıkıştırılmış bitmap’lerin kendi dosya biçimi olmadığından bunlar listede yer almaz. Hepsini dosya olarak kaydetmek için JPEXS Free Flash Decompiler gibi bir araç kullanın.',
    ),
  },
  {
    q: t('What are the tags in a SWF file?', 'SWF dosyasındaki etiketler nedir?'),
    a: t(
      'After the header a movie is a list of tags. A 16-bit number gives the code in its high 10 bits and the length in its low 6; the length 63 means that a 32-bit length follows. Some tags define a numbered object, others place it on the stage, and ShowFrame (code 1) ends a frame.',
      'Başlıktan sonra film bir etiket listesidir. 16 bitlik bir sayının yüksek 10 biti kodu, düşük 6 biti uzunluğu verir; 63 uzunluğu ardından 32 bitlik bir uzunluk geldiğini gösterir. Bazı etiketler numaralı bir nesne tanımlar, bazıları onu sahneye koyar, ShowFrame (kod 1) ise kareyi bitirir.',
    ),
  },
  {
    q: t('How can I tell which ActionScript version a SWF uses?', 'Bir SWF’nin hangi ActionScript sürümünü kullandığını nasıl anlarım?'),
    a: t(
      'Look at bit 3 of the FileAttributes tag (code 69). When it is set the code is ActionScript 3 in DoABC tags (code 82); otherwise it is ActionScript 1 or 2 in DoAction and DoInitAction tags (codes 12 and 59) and in the events of buttons and placed objects.',
      'FileAttributes etiketinin (kod 69) 3. bitine bakın. Açıksa kod, DoABC etiketlerindeki (kod 82) ActionScript 3’tür; değilse DoAction ve DoInitAction etiketlerinde (kod 12 ve 59) ve düğmelerle yerleştirilen nesnelerin olaylarında duran ActionScript 1 ya da 2’dir.',
    ),
  },
];
