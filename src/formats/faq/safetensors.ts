import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .safetensors file?', '.safetensors dosyası nedir?'),
    a: t(
      'A file with named arrays of numbers, called tensors, which are usually the weights of an AI model. It has three parts: 8 bytes with the length of the header, a JSON header that lists each tensor with its type, shape and place, and the numbers themselves. Hugging Face made the format; language models, Stable Diffusion checkpoints and LoRA files are shared in it.',
      'Tensör denen, adlandırılmış sayı dizilerini tutan bir dosyadır; bunlar çoğunlukla bir yapay zekâ modelinin ağırlıklarıdır. Üç parçası vardır: başlığın uzunluğunu veren 8 byte, her tensörü türü, şekli ve yeriyle listeleyen bir JSON başlığı ve sayıların kendisi. Formatı Hugging Face geliştirdi; dil modelleri, Stable Diffusion modelleri ve LoRA dosyaları bu biçimde paylaşılır.',
    ),
  },
  {
    q: t('How do I open a .safetensors file?', '.safetensors dosyası nasıl açılır?'),
    a: t(
      'To use the model, put the file where your program looks for models, such as the models folder of ComfyUI, or load it in Python with safetensors.torch.load_file("model.safetensors"). To see which tensors it holds, open it on this page. The page takes files up to 512 MB; of a larger one, the first megabytes are enough to read the header.',
      'Modeli kullanmak için dosyayı programınızın modelleri aradığı yere, örneğin ComfyUI’nin models klasörüne koyun ya da Python’da safetensors.torch.load_file("model.safetensors") ile yükleyin. Hangi tensörleri içerdiğini görmek için bu sayfada açın. Sayfa 512 MB’a kadar dosya açar; daha büyük bir dosyanın başlığını okumak için ilk birkaç megabyte’ı yeter.',
    ),
  },
  {
    q: t('Is safetensors safe? Can it contain a virus?', 'safetensors güvenli mi, virüs içerebilir mi?'),
    a: t(
      'Loading one does not run code. The header is JSON and the rest is numbers, so there is nothing to execute. The library also refuses a header over 100 MB, offsets that overlap and bytes that no tensor uses. A file could still make a program crash if that program has a bug, and the format says nothing about whether the model itself gives good answers.',
      'Yüklenmesi kod çalıştırmaz. Başlık JSON’dur, kalanı sayılardır; çalıştırılacak bir şey yoktur. Kütüphane ayrıca 100 MB’tan uzun başlığı, çakışan ofsetleri ve hiçbir tensörün kullanmadığı byte’ları reddeder. Yine de hatası olan bir program böyle bir dosyayla çökebilir; format, modelin iyi yanıt verip vermediği hakkında da bir şey söylemez.',
    ),
  },
  {
    q: t('What is the difference between .safetensors, .ckpt and .pt?', '.safetensors ile .ckpt ve .pt arasındaki fark nedir?'),
    a: t(
      '.ckpt, .pt and .bin files from PyTorch use pickle, a Python format that can name functions to call while it is read. A harmful file can therefore run any command. PyTorch 2.6 made the restricted mode weights_only=True the default for torch.load. A .safetensors file cannot name functions at all, and one tensor can be read without the rest.',
      'PyTorch’un .ckpt, .pt ve .bin dosyaları pickle kullanır; bu Python biçimi, okunurken çağrılacak fonksiyonları adlandırabilir. Zararlı bir dosya bu yüzden her komutu çalıştırabilir. PyTorch 2.6, torch.load için kısıtlı kip olan weights_only=True ayarını varsayılan yaptı. .safetensors dosyası ise fonksiyon adı taşıyamaz; ayrıca tek bir tensör, kalanı okunmadan alınabilir.',
    ),
  },
  {
    q: t('How do I read safetensors metadata without loading the model?', 'Modeli yüklemeden safetensors meta verisini nasıl okurum?'),
    a: t(
      'Read the first 8 bytes as a little-endian number N, then N bytes of JSON. That is the whole list of tensors, and __metadata__ if there is one. On a web server this takes two range requests. In Python, safe_open(path, framework="np") gives metadata() and keys() without reading the weights.',
      'İlk 8 byte’ı little-endian bir N sayısı olarak, ardından N byte’ı JSON olarak okuyun. Bu, tensörlerin tam listesidir; varsa __metadata__ da içindedir. Web sunucusundaki bir dosya için iki aralık (range) isteği yeter. Python’da safe_open(yol, framework="np") ağırlıkları okumadan metadata() ve keys() sonuçlarını verir.',
    ),
  },
  {
    q: t('What do F16, BF16 and F8_E4M3 mean?', 'F16, BF16 ve F8_E4M3 ne demek?'),
    a: t(
      'They are the types of the stored numbers. F32 takes 4 bytes for each weight. F16 takes 2 bytes. BF16 also takes 2, with the range of F32 but fewer digits. F8_E4M3 takes 1 byte: 4 bits for the exponent and 3 for the fraction. The size of a tensor is its shape multiplied out, times the size of the type.',
      'Saklanan sayıların türleridir. F32 her ağırlık için 4 byte tutar. F16 2 byte tutar. BF16 da 2 byte’tır; aralığı F32 kadar geniştir, basamağı daha azdır. F8_E4M3 1 byte’tır: 4 biti üs, 3 biti kesir içindir. Bir tensörün boyutu, şeklindeki sayıların çarpımı ile türün boyutunun çarpımıdır.',
    ),
  },
  {
    q: t('What does “incomplete metadata, file not fully covered” mean?', '“incomplete metadata, file not fully covered” hatası ne demek?'),
    a: t(
      'The file is longer or shorter than its header says, most often because the download stopped. The last tensor must end exactly where the file ends. Open the file here: the diagnosis shows which tensors are missing. Then download it again and compare the size, or the SHA-256, with the page you got it from.',
      'Dosya, başlığının söylediğinden kısa ya da uzundur; çoğunlukla indirme yarıda kalmıştır. Son tensör tam dosyanın bittiği yerde bitmelidir. Dosyayı burada açın: teşhis, hangi tensörlerin eksik olduğunu gösterir. Sonra yeniden indirin ve boyutunu ya da SHA-256 değerini aldığınız sayfadakiyle karşılaştırın.',
    ),
  },
];
