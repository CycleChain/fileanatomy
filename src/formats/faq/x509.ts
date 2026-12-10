import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I tell a PEM certificate from a DER one?', 'PEM bir sertifikayı DER olandan nasıl ayırırım?'),
    a: t(
      'PEM is text: a line such as -----BEGIN CERTIFICATE-----, base64 lines, and a matching -----END CERTIFICATE----- line (RFC 7468). DER is the same data as raw binary and almost always starts with 30 82: an ASN.1 SEQUENCE whose length takes two bytes. The extensions .crt and .cer are used for both, .pem means text and .der usually means binary, so open the file and look at the first bytes.',
      'PEM metindir: -----BEGIN CERTIFICATE----- gibi bir satır, base64 satırları ve eşleşen bir -----END CERTIFICATE----- satırı (RFC 7468). DER aynı verinin ham ikili hâlidir ve neredeyse her zaman 30 82 ile, yani uzunluğu iki byte tutan bir ASN.1 SEQUENCE ile başlar. .crt ve .cer uzantıları ikisi için de kullanılır, .pem metin, .der ise genelde ikili demektir; bu yüzden dosyayı açıp ilk byte’lara bakın.',
    ),
  },
  {
    q: t('What is inside an X.509 certificate?', 'Bir X.509 sertifikasının içinde ne var?'),
    a: t(
      'Three parts (RFC 5280): the TBSCertificate, the signature algorithm, and the signature. The TBSCertificate holds the version, serial number, issuer, validity dates, subject, the subject public key and, in v3 certificates, extensions such as Subject alternative name, Key usage, Basic constraints and the key identifiers. Everything is DER-encoded ASN.1, so each field is a tag, a length and a value.',
      'Üç kısım (RFC 5280): TBSCertificate, imza algoritması ve imza. TBSCertificate sürümü, seri numarasını, düzenleyeni, geçerlilik tarihlerini, konuyu, konunun açık anahtarını ve v3 sertifikalarda Subject alternative name, Key usage, Basic constraints ve anahtar kimlikleri gibi uzantıları taşır. Hepsi DER ile kodlanmış ASN.1’dir; her alan bir etiket, bir uzunluk ve bir değerdir.',
    ),
  },
  {
    q: t('How can I tell the key type and size?', 'Anahtar türünü ve boyutunu nasıl anlarım?'),
    a: t(
      'Look at the algorithm OID in SubjectPublicKeyInfo. rsaEncryption (1.2.840.113549.1.1.1) means RSA, and the key size is the bit length of the modulus, for example 2048. ecPublicKey (1.2.840.10045.2.1) means an elliptic curve key; the OID next to it names the curve, such as prime256v1 for P-256 or secp384r1 for P-384. Ed25519 (1.3.101.112) has a fixed 32-byte key.',
      'SubjectPublicKeyInfo içindeki algoritma OID’ine bakın. rsaEncryption (1.2.840.113549.1.1.1) RSA demektir; anahtar boyutu modülün bit uzunluğudur, örneğin 2048. ecPublicKey (1.2.840.10045.2.1) eliptik eğri anahtarı demektir; yanındaki OID eğriyi adlandırır: P-256 için prime256v1, P-384 için secp384r1 gibi. Ed25519’un (1.3.101.112) anahtarı sabit 32 byte’tır.',
    ),
  },
  {
    q: t('Which signature algorithm and hash does a certificate use?', 'Bir sertifika hangi imza algoritmasını ve özeti kullanır?'),
    a: t(
      'The signatureAlgorithm after the TBSCertificate names both, for example sha256WithRSAEncryption (RSA PKCS#1 v1.5 with SHA-256) or ecdsa-with-SHA384. A copy of it sits inside the TBSCertificate, and the two must match. Ed25519 has no separate hash choice. Current browsers reject TLS certificates signed with MD5 or SHA-1.',
      'TBSCertificate’ten sonraki signatureAlgorithm ikisini birden adlandırır; örneğin sha256WithRSAEncryption (SHA-256 ile RSA PKCS#1 v1.5) ya da ecdsa-with-SHA384. Bir kopyası TBSCertificate’in içinde de bulunur ve ikisi aynı olmalıdır. Ed25519’da ayrıca seçilen bir özet yoktur. Güncel tarayıcılar MD5 ya da SHA-1 ile imzalanmış TLS sertifikalarını reddeder.',
    ),
  },
  {
    q: t('Is a .crt file encrypted?', 'Bir .crt dosyası şifreli midir?'),
    a: t(
      'No. A certificate is public and is signed, not encrypted: anyone can read it, and the signature only proves who issued it. Private keys can be encrypted. The modern form is PKCS#8 (-----BEGIN ENCRYPTED PRIVATE KEY-----) with PBES2: a key derived from the password with PBKDF2 or scrypt and a cipher such as AES-256-CBC. The legacy OpenSSL form has Proc-Type: 4,ENCRYPTED and DEK-Info headers that name the cipher and IV; it derives the key with a single MD5 pass (EVP_BytesToKey) and is weak.',
      'Hayır. Sertifika herkese açıktır ve şifrelenmez, imzalanır: herkes okuyabilir, imza yalnızca kimin düzenlediğini kanıtlar. Özel anahtarlar ise şifrelenebilir. Modern biçim PBES2’li PKCS#8’dir (-----BEGIN ENCRYPTED PRIVATE KEY-----): anahtar paroladan PBKDF2 ya da scrypt ile türetilir ve AES-256-CBC gibi bir şifreleme algoritması kullanılır. OpenSSL’in eski biçiminde Proc-Type: 4,ENCRYPTED başlığı ile şifreleme algoritmasını ve IV’yi veren DEK-Info başlığı bulunur; bu biçim anahtarı tek bir MD5 geçişiyle türetir (EVP_BytesToKey) ve zayıftır.',
    ),
  },
  {
    q: t('Can one file hold a whole certificate chain?', 'Bir dosya bütün bir sertifika zincirini taşıyabilir mi?'),
    a: t(
      'Yes, in PEM: blocks are simply placed one after another, usually the server certificate first and then the intermediates. A key and its certificate can also share one file. A DER certificate file holds a single certificate, so a binary chain needs one file per certificate or a PKCS#7 (.p7b) bundle.',
      'Evet, PEM’de: bloklar art arda dizilir; genelde önce sunucu sertifikası, ardından ara sertifikalar gelir. Bir anahtar ile sertifikası da aynı dosyada durabilir. Bir DER sertifika dosyası tek bir sertifika taşır; bu yüzden ikili bir zincir için ya her sertifikaya ayrı bir dosya ya da bir PKCS#7 (.p7b) paketi gerekir.',
    ),
  },
  {
    q: t('Can I inspect a certificate or key on this site?', 'Bir sertifikayı ya da anahtarı bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here and every ASN.1 field it can read is mapped to its bytes, or for PEM to the base64 characters that carry it; the file never leaves your browser. The first line of each block sums up the key type and size, the signature algorithm, and for an encrypted PKCS#8 key the cipher and key derivation function. Each block of a PEM chain is shown on its own (up to 64 per file). The signature is not verified and validity dates are not compared with today. A legacy encrypted key shows its DEK-Info cipher, but its body stays one opaque field. A DER file holding a key rather than a certificate, or a v1 certificate without a version field, may not be recognised.',
      'Evet: dosyayı burada açtığınızda okunabilen her ASN.1 alanı ait olduğu byte’lara, PEM’de ise onu taşıyan base64 karakterlerine eşlenir; dosya tarayıcınızdan hiç çıkmaz. Her bloğun ilk satırı anahtar türünü ve boyutunu, imza algoritmasını ve şifreli bir PKCS#8 anahtarında şifreleme algoritmasını ve anahtar türetme işlevini özetler. Bir PEM zincirinin her bloğu ayrı gösterilir (dosya başına en çok 64). İmza doğrulanmaz ve geçerlilik tarihleri bugünle karşılaştırılmaz. Eski biçimde şifreli bir anahtarın DEK-Info’daki şifreleme algoritması gösterilir ama gövdesi tek bir opak alan olarak kalır. Sertifika yerine anahtar taşıyan bir DER dosyası ya da sürüm alanı olmayan bir v1 sertifika tanınmayabilir.',
    ),
  },
];
