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
  {
    q: t('What is the DDS file format?', 'DDS dosya formatı nedir?'),
    a: t(
      'DDS (DirectDraw Surface) is Microsoft’s container format for GPU textures, introduced with DirectX 7. A .dds file stores the pixels in the form the graphics card uses, often block-compressed. It can also hold the mipmaps, the six faces of a cube map or the slices of a texture array. Games and 3D tools use it because the texture can be uploaded to the GPU without decoding.',
      'DDS (DirectDraw Surface), Microsoft’un GPU dokuları için kapsayıcı biçimidir ve DirectX 7 ile tanıtıldı. Bir .dds dosyası pikselleri ekran kartının kullandığı biçimde, çoğunlukla blok sıkıştırmalı olarak saklar. Mipmap’leri, bir küp haritasının altı yüzünü ya da bir doku dizisinin dilimlerini de tutabilir. Oyunlar ve 3D araçlar bu biçimi kullanır, çünkü doku çözülmeden GPU’ya yüklenebilir.',
    ),
  },
  {
    q: t('What is in the 128-byte DDS header?', '128 byte’lık DDS başlığında ne var?'),
    a: t(
      'The 4-byte magic "DDS " and a 124-byte DDS_HEADER. Its fields sit at these file offsets: flags at 8, height at 12, width at 16, pitch or linear size at 20, depth at 24 and mipmap count at 28. The 32-byte DDS_PIXELFORMAT starts at 76, with its FourCC at 84. caps, caps2, caps3 and caps4 follow at 108, 112, 116 and 120. All fields are little-endian 32-bit integers, and pixel data starts at offset 128 unless a DX10 header follows.',
      '4 byte’lık "DDS " sihirli değeri ve 124 byte’lık DDS_HEADER. Alanları şu dosya konumlarındadır: flags 8’de, yükseklik 12’de, genişlik 16’da, pitch ya da doğrusal boyut 20’de, derinlik 24’te ve mipmap sayısı 28’de. 32 byte’lık DDS_PIXELFORMAT 76’da başlar ve FourCC alanı 84’tedir. caps, caps2, caps3 ve caps4 sırasıyla 108, 112, 116 ve 120’de gelir. Tüm alanlar little-endian 32 bit tamsayıdır; ardından DX10 başlığı gelmiyorsa piksel verisi 128. konumda başlar.',
    ),
  },
  {
    q: t('When does a DDS file have a DX10 header?', 'Bir DDS dosyasında DX10 başlığı ne zaman bulunur?'),
    a: t(
      'When the FourCC at offset 84 is "DX10" (44 58 31 30). A 20-byte DDS_HEADER_DXT10 then follows at offset 128: dxgiFormat, resourceDimension, miscFlag, arraySize and miscFlags2, five 32-bit values. Pixel data starts at offset 148 instead of 128. Writers need it for formats the legacy FourCC cannot name, such as BC6H, BC7 and the sRGB variants, and for texture arrays.',
      'Konum 84’teki FourCC "DX10" (44 58 31 30) olduğunda. Bu durumda 128. konumda 20 byte’lık DDS_HEADER_DXT10 gelir: dxgiFormat, resourceDimension, miscFlag, arraySize ve miscFlags2, beş adet 32 bit değer. Piksel verisi 128 yerine 148. konumda başlar. Yazıcılar bu başlığa eski FourCC’nin adlandıramadığı BC6H, BC7 ve sRGB türevleri gibi biçimler ve doku dizileri için ihtiyaç duyar.',
    ),
  },
  {
    q: t('Which programs open DDS files?', 'DDS dosyalarını hangi programlar açar?'),
    a: t(
      'GIMP 2.10 and later and Paint.NET open and save DDS without plugins. Microsoft’s texconv tool from DirectXTex converts DDS to and from PNG and other formats on the command line. Photoshop needs a plugin such as the NVIDIA Texture Tools Exporter.',
      'GIMP 2.10 ve sonrası ile Paint.NET, DDS dosyalarını eklentisiz açar ve kaydeder. Microsoft’un DirectXTex içindeki texconv aracı, komut satırında DDS’yi PNG ve diğer biçimlere, onlardan da DDS’ye dönüştürür. Photoshop için NVIDIA Texture Tools Exporter gibi bir eklenti gerekir.',
    ),
  },
];
