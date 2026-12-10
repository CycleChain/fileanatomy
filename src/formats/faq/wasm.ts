import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a WebAssembly (.wasm) file?', 'Bir WebAssembly (.wasm) dosyası nasıl tanınır?'),
    a: t(
      'It starts with the magic 00 61 73 6D ("\\0asm") at offset 0, followed by a 4-byte little-endian version. A core module has version 1, written 01 00 00 00.',
      'Dosya ofset 0’da 00 61 73 6D ("\\0asm") imzasıyla başlar, ardından 4 byte’lık little-endian bir sürüm gelir. Çekirdek bir modülde sürüm 1’dir ve 01 00 00 00 olarak yazılır.',
    ),
  },
  {
    q: t('What is the overall structure of a .wasm module?', 'Bir .wasm modülünün genel yapısı nasıldır?'),
    a: t(
      'After the 8-byte header comes a sequence of sections, each a one-byte id, a size as an unsigned LEB128 and that many bytes of content. Known sections (type, import, function, table, memory, global, export, start, element, code, data and others) appear at most once and in a fixed order, while custom sections (id 0) may appear anywhere.',
      '8 byte’lık başlıktan sonra bir bölüm dizisi gelir; her bölüm tek byte’lık bir kimlik, işaretsiz LEB128 olarak bir boyut ve o kadar byte’lık içerikten oluşur. Bilinen bölümler (type, import, function, table, memory, global, export, start, element, code, data ve diğerleri) en fazla bir kez ve sabit bir sırayla bulunur; özel bölümler (kimlik 0) ise her yerde yer alabilir.',
    ),
  },
  {
    q: t('What byte order does WebAssembly use?', 'WebAssembly hangi byte sırasını kullanır?'),
    a: t(
      'Fixed-width values such as the version and f32/f64 constants are little-endian. Integers such as sizes, counts and indices use variable-length LEB128, at most 5 bytes for a 32-bit value and 10 bytes for a 64-bit one.',
      'Sürüm ve f32/f64 sabitleri gibi sabit genişlikli değerler little-endian’dır. Boyutlar, sayılar ve indeksler gibi tamsayılar değişken uzunluklu LEB128 kullanır; 32-bit bir değer için en fazla 5 byte, 64-bit bir değer için en fazla 10 byte.',
    ),
  },
  {
    q: t('Does a .wasm file have a checksum?', '.wasm dosyasında bir sağlama var mı?'),
    a: t(
      'No, the format has no checksum or signature. Integrity is enforced by validation: the engine checks section sizes, ordering and the types of every function body before running the module, and rejects it if anything is malformed.',
      'Hayır, biçimde sağlama ya da imza yoktur. Bütünlüğü doğrulama sağlar: motor, modülü çalıştırmadan önce bölüm boyutlarını, sıralamayı ve her işlev gövdesinin türlerini denetler; bozuk bir şey varsa modülü reddeder.',
    ),
  },
  {
    q: t('What is the difference between a core module and a component?', 'Çekirdek modül ile bileşen (component) arasındaki fark nedir?'),
    a: t(
      'Both start with 00 61 73 6D, but a component-model binary sets the layer field (offsets 6 and 7) to 01 00, while a core module has 00 00 there. Components wrap core modules with typed interfaces and use their own section layout.',
      'İkisi de 00 61 73 6D ile başlar; ancak bileşen modeli ikilisinde katman alanı (ofset 6 ve 7) 01 00’dır, çekirdek modülde ise orada 00 00 bulunur. Bileşenler, çekirdek modülleri türleri tanımlı arayüzlerle sarar ve kendi bölüm düzenlerini kullanır.',
    ),
  },
  {
    q: t('How does .wasm differ from .wat?', '.wasm ile .wat arasındaki fark nedir?'),
    a: t(
      '.wasm is the compact binary format that engines load, while .wat is the human-readable text format written as S-expressions. Both describe the same module structure, and tools such as wat2wasm and wasm2wat convert between them.',
      '.wasm motorların yüklediği kompakt ikili biçimdir; .wat ise S-ifadeleriyle yazılan, insanın okuyabileceği metin biçimidir. İkisi de aynı modül yapısını tanımlar; wat2wasm ve wasm2wat gibi araçlar birinden ötekine çevirir.',
    ),
  },
  {
    q: t('Why does my .wasm file fail to load?', '.wasm dosyam neden yüklenmiyor?'),
    a: t(
      'If the file does not start with 00 61 73 6D it is not raw WebAssembly, for example a gzip-compressed file (1F 8B) or an HTML error page saved under a .wasm name. A truncated download makes a section size run past the end of the file, and WebAssembly.instantiateStreaming also refuses responses not served as application/wasm.',
      'Dosya 00 61 73 6D ile başlamıyorsa ham WebAssembly değildir; örneğin gzip ile sıkıştırılmış bir dosya (1F 8B) ya da .wasm adıyla kaydedilmiş bir HTML hata sayfasıdır. Yarım kalan bir indirme bir bölüm boyutunun dosya sonunu aşmasına yol açar; WebAssembly.instantiateStreaming de application/wasm olarak sunulmayan yanıtları reddeder.',
    ),
  },
  {
    q: t('Can I inspect a .wasm file on this site?', 'Bir .wasm dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here and it is parsed in your browser, it never leaves your device. Every section is mapped with its types, imports, exports, globals, data segments and the name section, but function bodies are not disassembled, GC types and element segments stay as one field, and component-model binaries are shown as one body.',
      'Evet: dosyayı burada açın, tarayıcınızda çözümlenir ve cihazınızdan hiç çıkmaz. Her bölüm türleri, içe ve dışa aktarmaları, global değişkenleri, veri segmentleri ve name bölümüyle haritalanır; ancak işlev gövdeleri disassemble edilmez, GC türleri ve element segmentleri tek alan olarak kalır, bileşen modeli ikilileri de tek bir gövde olarak gösterilir.',
    ),
  },
];
