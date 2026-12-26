import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a PCAP file?', 'PCAP dosyası nedir?'),
    a: t(
      'A recording of network traffic, packet by packet. tcpdump, Wireshark and other programs write it. For each packet it holds the time, the size and the bytes as they were on the network, from the Ethernet header to the data. The file itself does not say which protocols are inside; a reader works that out from the packets.',
      'Ağ trafiğinin paket paket kaydıdır. tcpdump, Wireshark ve başka programlar yazar. Her paketin zamanını, boyutunu ve ağdaki byte’larını Ethernet başlığından veriye kadar tutar. İçinde hangi protokollerin olduğunu dosya söylemez; okuyan program bunu paketlerden çıkarır.',
    ),
  },
  {
    q: t('How do I open a PCAP file?', 'PCAP dosyası nasıl açılır?'),
    a: t(
      'Open it in Wireshark, or in a terminal with tcpdump -nn -r file.pcap. To see which byte means what, open it on this page: it names the headers of Ethernet, IPv4, IPv6, TCP, UDP, ICMP, ARP and DNS. The file is read in your browser and is not uploaded.',
      'Wireshark ile ya da terminalde tcpdump -nn -r dosya.pcap komutuyla açılır. Hangi byte’ın ne anlama geldiğini görmek için bu sayfada açın: Ethernet, IPv4, IPv6, TCP, UDP, ICMP, ARP ve DNS başlıkları adlandırılır. Dosya tarayıcınızda okunur, hiçbir yere yüklenmez.',
    ),
  },
  {
    q: t('What is the difference between pcap and pcapng?', 'pcap ile pcapng arasındaki fark nedir?'),
    a: t(
      'pcap has one 24-byte header and then only packets, all of one link type. pcapng is a chain of blocks. It can describe several network interfaces, set the time unit for each, and hold comments, host names, packet counters and decryption keys. pcap starts with D4 C3 B2 A1 or one of three related values, pcapng with 0A 0D 0D 0A. Wireshark saves pcapng by default.',
      'pcap’te 24 byte’lık tek bir başlık, ardından yalnızca paketler vardır; hepsinin bağlantı türü aynıdır. pcapng ise bir blok zinciridir. Birden çok ağ arayüzünü tanımlayabilir, her biri için zaman birimi belirleyebilir; yorum, makine adı, paket sayacı ve şifre çözme anahtarı tutabilir. pcap D4 C3 B2 A1 ya da üç benzer değerden biriyle, pcapng 0A 0D 0D 0A ile başlar. Wireshark varsayılan olarak pcapng kaydeder.',
    ),
  },
  {
    q: t('Why do some PCAP files start with D4 C3 B2 A1 and others with A1 B2 C3 D4?', 'Neden bazı PCAP dosyaları D4 C3 B2 A1, bazıları A1 B2 C3 D4 ile başlar?'),
    a: t(
      'It is the same number, 0xA1B2C3D4, in two byte orders. A little-endian machine, such as any PC, stores the lowest byte first and writes D4 C3 B2 A1. The order also holds for all other numbers in the file and packet headers. 4D 3C B2 A1 and A1 B2 3C 4D are the same pair for files with times in nanoseconds.',
      'İkisi aynı sayının, 0xA1B2C3D4’ün iki byte sırasıdır. PC gibi little-endian bir makine en düşük byte’ı önce saklar ve D4 C3 B2 A1 yazar. Bu sıra, dosya ve paket başlıklarındaki bütün sayılar için de geçerlidir. 4D 3C B2 A1 ile A1 B2 3C 4D, zamanları nanosaniye olan dosyalardaki aynı ikilidir.',
    ),
  },
  {
    q: t('What does “cut short in the middle of a packet” or “truncated dump file” mean?', '“cut short in the middle of a packet” ya da “truncated dump file” ne demek?'),
    a: t(
      'The file ends before the last packet does. That happens when a capture is stopped by force, the disk is full, or a copy is not finished. The packets in front of the break are fine, and the last length field shows how many bytes are missing. In Wireshark you can save the file again to get one without the broken packet.',
      'Dosya, son paket tamamlanmadan bitiyor demektir. Yakalama zorla durdurulduğunda, disk dolduğunda ya da kopyalama yarım kaldığında olur. Kopmadan önceki paketler sağlamdır; son uzunluk alanı kaç byte’ın eksik olduğunu gösterir. Dosyayı Wireshark’ta yeniden kaydederseniz bozuk paketi içermeyen bir dosya elde edersiniz.',
    ),
  },
  {
    q: t('Can a PCAP file contain passwords?', 'PCAP dosyasında parola bulunabilir mi?'),
    a: t(
      'Yes. Everything sent without encryption is readable, for example HTTP, FTP or Telnet logins. Encrypted traffic such as HTTPS still shows addresses, times and sizes, and DNS queries often show the names of the sites. A pcapng file can also hold the keys that decrypt its own traffic. Treat a capture as private before you share it.',
      'Evet. Şifrelenmeden gönderilen her şey okunabilir; örneğin HTTP, FTP ya da Telnet oturum bilgileri. HTTPS gibi şifreli trafikte bile adresler, zamanlar ve boyutlar görünür; DNS sorguları da çoğu zaman sitelerin adını gösterir. pcapng dosyası kendi trafiğinin şifresini çözen anahtarları da içerebilir. Bir yakalamayı paylaşmadan önce özel veri sayın.',
    ),
  },
  {
    q: t('How do I convert pcapng to pcap?', 'pcapng dosyasını pcap’e nasıl çeviririm?'),
    a: t(
      'Use editcap, which comes with Wireshark: editcap -F pcap in.pcapng out.pcap. In Wireshark itself, choose Save As and the pcap type. Comments, host names and interface details are lost, because pcap has no place for them. It also works only when all packets have one link type.',
      'Wireshark ile gelen editcap aracını kullanın: editcap -F pcap girdi.pcapng cikti.pcap. Wireshark’ın kendisinde Farklı Kaydet’i ve pcap türünü seçin. Yorumlar, makine adları ve arayüz ayrıntıları kaybolur, çünkü pcap’te bunlara yer yoktur. Çevirme yalnızca bütün paketlerin bağlantı türü aynıysa mümkündür.',
    ),
  },
  {
    q: t('Is a .cap file the same as a .pcap file?', '.cap dosyası .pcap ile aynı mıdır?'),
    a: t(
      'Often, but not always. Several capture programs used .cap for formats of their own. The first bytes decide: D4 C3 B2 A1 or A1 B2 C3 D4 is pcap, 0A 0D 0D 0A is pcapng. If the file starts with something else, it is another format and renaming it does not help.',
      'Çoğu zaman evet, ama her zaman değil. .cap uzantısını kendi biçimleri için kullanan birçok yakalama programı olmuştur. Kararı ilk byte’lar verir: D4 C3 B2 A1 ya da A1 B2 C3 D4 pcap’tir, 0A 0D 0D 0A pcapng’dir. Dosya başka byte’larla başlıyorsa başka bir biçimdir ve adını değiştirmek işe yaramaz.',
    ),
  },
];
