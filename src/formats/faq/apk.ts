import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('Is an APK a ZIP file?', 'APK bir ZIP dosyası mı?'),
    a: t(
      'Yes, with fixed entries: AndroidManifest.xml in binary XML, classes.dex with the compiled code, resources.arsc and res/ with resources, lib/ with native libraries and META-INF/ with the v1 signature. A split package holds only some of these: one for a CPU type has the manifest and lib/, but no classes.dex. On this page the Contents tab lists the entries, and Open shows one of them; a native library opens as ELF, field by field. Binary XML and DEX are shown as raw bytes.',
      'Evet, sabit kayıtlarla: ikili XML olarak AndroidManifest.xml, derlenmiş kodla classes.dex, kaynaklarla resources.arsc ve res/, yerel kütüphanelerle lib/ ve v1 imzasıyla META-INF/. Bölünmüş bir paket bunların yalnızca bir kısmını taşır: tek bir işlemci türü için olanda manifest ve lib/ vardır, classes.dex yoktur. Bu sayfada İçerik sekmesi kayıtları listeler, Aç düğmesi birini gösterir; yerel kütüphane alan alan ELF olarak açılır. İkili XML ve DEX ham byte olarak gösterilir.',
    ),
  },
  {
    q: t('What is the APK Signing Block?', 'APK İmza Bloğu nedir?'),
    a: t(
      'A block inserted between the last file and the central directory by the v2 and later signature schemes. It ends with its size and the text "APK Sig Block 42", and holds ID-value pairs: 0x7109871A for v2, 0xF05368C0 for v3. The signature covers every byte of the file outside the block.',
      'v2 ve sonraki imza şemalarının son dosya ile merkezi dizin arasına eklediği blok. Boyutu ve "APK Sig Block 42" metniyle biter; kimlik-değer çiftleri taşır: v2 için 0x7109871A, v3 için 0xF05368C0. İmza, dosyanın blok dışındaki her byte’ını kapsar.',
    ),
  },
  {
    q: t('Why does changing one byte break an APK’s signature?', 'Tek bir byte’ı değiştirmek APK imzasını neden bozar?'),
    a: t(
      'Scheme v2 and v3 sign digests of the whole file in 1 MiB chunks, not of single entries. Any change outside the signing block, even in a ZIP comment or alignment, makes verification fail.',
      'v2 ve v3 şemaları tek tek kayıtların değil, tüm dosyanın 1 MiB’lık parçalarının özetlerini imzalar. İmza bloğu dışındaki herhangi bir değişiklik, bir ZIP yorumunda ya da hizalamada bile, doğrulamayı başarısız kılar.',
    ),
  },
  {
    q: t('What does zipalign do?', 'zipalign ne yapar?'),
    a: t(
      'It pads the extra field of uncompressed entries so their data starts on a 4-byte boundary (16 KiB pages for native libraries), so Android can map them into memory directly. It must run before v2 signing.',
      'Sıkıştırılmamış kayıtların ek alanını doldurur; böylece verileri 4 byte sınırında (yerel kütüphaneler için 16 KiB sayfalarda) başlar ve Android onları doğrudan belleğe eşleyebilir. v2 imzalamadan önce çalışmalıdır.',
    ),
  },
];
