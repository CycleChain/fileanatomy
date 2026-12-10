import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a DDS file from its bytes?', 'Bir DDS dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the ASCII text "DDS " (44 44 53 20), followed by the header size 124 as a little-endian 32-bit value (7C 00 00 00).',
      'ASCII "DDS " metniyle (44 44 53 20) başlar, ardından little-endian 32 bitlik değer olarak 124 başlık boyutu gelir (7C 00 00 00).',
    ),
  },
  {
    q: t('What do DXT1, DXT5 and BC7 mean?', 'DXT1, DXT5 ve BC7 ne anlama gelir?'),
    a: t(
      'They are block compression formats that GPUs decode directly. Each 4×4 pixel block becomes 8 bytes (BC1/DXT1, BC4) or 16 bytes (BC2, BC3/DXT5, BC5, BC6H, BC7). DXT names come from the legacy FourCC field; BC6H and BC7 can only be stored with the DX10 header and a DXGI format.',
      'GPU’ların doğrudan çözdüğü blok sıkıştırma biçimleridir. Her 4×4 piksellik blok 8 byte (BC1/DXT1, BC4) ya da 16 byte (BC2, BC3/DXT5, BC5, BC6H, BC7) olur. DXT adları eski FourCC alanından gelir; BC6H ve BC7 yalnızca DX10 başlığı ve bir DXGI biçimiyle saklanabilir.',
    ),
  },
  {
    q: t('How are the mipmaps laid out?', 'Mipmap’ler nasıl dizilir?'),
    a: t(
      'Right after the header, from the full-size level down: each level halves the width and height, rounded down but never below 1. For block-compressed formats every level takes at least one block, so the 2×2 and 1×1 levels of a DXT1 texture still use 8 bytes each.',
      'Başlıktan hemen sonra, tam boyutlu seviyeden aşağı doğru: her seviye genişliği ve yüksekliği yarıya indirir, aşağı yuvarlar ama 1’in altına inmez. Blok sıkıştırmalı biçimlerde her seviye en az bir blok kaplar; bu yüzden bir DXT1 dokusunun 2×2 ve 1×1 seviyeleri de 8’er byte kullanır.',
    ),
  },
  {
    q: t('How are cube maps and texture arrays stored?', 'Küp haritaları ve doku dizileri nasıl saklanır?'),
    a: t(
      'One full mip chain after another: for each array slice, the faces in the order +X, -X, +Y, -Y, +Z, -Z, and for each face all its mip levels. Legacy files mark the faces in caps2; DX10 files set bit 2 of miscFlag and give the number of cubes in arraySize.',
      'Tam mip zincirleri art arda gelir: her dizi dilimi için yüzler +X, -X, +Y, -Y, +Z, -Z sırasıyla ve her yüz için tüm mip seviyeleri. Eski dosyalar yüzleri caps2’de işaretler; DX10 dosyaları miscFlag’in 2. bitini açar ve küp sayısını arraySize’da verir.',
    ),
  },
  {
    q: t('Can I trust the pitch and flags fields?', 'Pitch ve flags alanlarına güvenebilir miyim?'),
    a: t(
      'Not fully. Microsoft notes that writers often set dwFlags and dwPitchOrLinearSize incorrectly, so readers compute surface sizes from the width, height and format instead.',
      'Tam olarak değil. Microsoft, yazıcıların dwFlags ve dwPitchOrLinearSize alanlarını sık sık yanlış ayarladığını belirtir; bu yüzden okuyucular yüzey boyutlarını genişlik, yükseklik ve biçimden hesaplar.',
    ),
  },
];
