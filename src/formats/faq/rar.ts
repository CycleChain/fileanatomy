import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a RAR file from its bytes?', 'Bir RAR dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with "Rar!" followed by 1A 07. RAR 5 archives continue with 01 00 (8 bytes in all); RAR 1.5 to 4 archives with a single 00 (7 bytes).',
      '"Rar!" ve ardından 1A 07 ile başlar. RAR 5 arşivleri 01 00 ile devam eder (toplam 8 byte); RAR 1.5-4 arşivleri tek bir 00 ile (7 byte).',
    ),
  },
  {
    q: t('How is a RAR 5 block laid out?', 'RAR 5 bloğu nasıl düzenlenir?'),
    a: t(
      'A CRC-32 of the header, then the header size, type and flags as variable-length integers (7 bits per byte, low bits first). Flags say whether an extra area and a data area follow; the data, such as a file’s compressed bytes, comes after the header.',
      'Başlığın CRC-32’si, ardından değişken uzunluklu tamsayılar (byte başına 7 bit, önce düşük bitler) olarak başlık boyutu, türü ve bayrakları. Bayraklar bir ek alanın ve veri alanının gelip gelmediğini söyler; bir dosyanın sıkıştırılmış byte’ları gibi veri, başlıktan sonra gelir.',
    ),
  },
  {
    q: t('Why can I see file names in an encrypted RAR?', 'Şifreli bir RAR’da dosya adlarını neden görebiliyorum?'),
    a: t(
      'Only the file data is encrypted unless the archive was made with header encryption (rar -hp). Then an encryption header (type 4) comes right after the signature, and every header after it, names included, is encrypted.',
      'Arşiv başlık şifrelemesiyle (rar -hp) yapılmadıkça yalnızca dosya verisi şifrelenir. Başlık şifrelemesinde imzanın hemen ardından bir şifreleme başlığı (tür 4) gelir ve sonraki tüm başlıklar, adlar dahil, şifrelenir.',
    ),
  },
  {
    q: t('What does the compression field in a RAR 5 file header mean?', 'RAR 5 dosya başlığındaki sıkıştırma alanı ne anlama gelir?'),
    a: t(
      'Bits 0-5 are the algorithm version, bit 6 marks a solid file that continues the previous file’s dictionary, bits 7-9 the method from 0 (store) to 5 (best), and the bits from 10 on the dictionary size. In version 0, bits 10-13 give N and the size is 128 KB × 2^N, up to 4 GB. Version 1, which RAR 7 added, uses bits 10-14 for N and adds bits 15-19 as thirty-seconds of that size, for dictionaries up to 1 TB.',
      '0-5. bitler algoritma sürümü, 6. bit önceki dosyanın sözlüğüyle devam eden katı (solid) dosyayı işaretler, 7-9. bitler 0 (saklama) ile 5 (en iyi) arası yöntem, 10. bitten sonrası da sözlük boyutudur. Sürüm 0’da 10-13. bitler N’yi verir ve boyut 128 KB × 2^N olur; en çok 4 GB. RAR 7 ile gelen sürüm 1’de N 10-14. bitlerdedir; 15-19. bitler bu boyutun otuz ikide biri kadar ekler ve sözlük 1 TB’a kadar çıkar.',
    ),
  },
  {
    q: t('Can I open the files in a RAR archive on this site?', 'RAR arşivindeki dosyaları bu sitede açabilir miyim?'),
    a: t(
      'Only files stored without compression (method 0). The Contents tab lists every file in the archive, and those have an Open button. The rows of the others give the reason: “compressed with RAR”, “encrypted” or “split across volumes”. Most RAR files are compressed, so you need a RAR program to read them; this page shows their names, sizes, dates and checksums.',
      'Yalnızca sıkıştırılmadan saklananları (yöntem 0). İçerik sekmesi arşivdeki bütün dosyaları listeler; bu dosyaların yanında Aç düğmesi bulunur. Diğerlerinin satırında nedeni yazar: “RAR sıkıştırması”, “şifreli” ya da “ciltlere bölünmüş”. RAR’daki dosyaların çoğu sıkıştırılmıştır; onları okumak için bir RAR programı gerekir. Bu sayfa adlarını, boyutlarını, tarihlerini ve sağlamalarını gösterir.',
    ),
  },
];
