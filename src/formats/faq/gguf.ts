import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a GGUF file?', 'GGUF dosyası nedir?'),
    a: t(
      'A language model, or another neural network, in one file. It holds the weights as numbers, often packed to about 4 bits each, together with everything a program needs to run them: the architecture, the vocabulary and the settings. llama.cpp defined the format in 2023, and LM Studio, Ollama and other local AI programs read it.',
      'Tek dosyaya konmuş bir dil modeli ya da başka bir sinir ağıdır. Ağırlıkları, çoğunlukla her biri yaklaşık 4 bite sıkıştırılmış sayılar olarak tutar; bir programın onları çalıştırması için gereken her şey de yanındadır: mimari, sözcük dağarcığı ve ayarlar. Formatı 2023’te llama.cpp projesi tanımladı; LM Studio, Ollama ve başka yerel yapay zekâ programları da okur.',
    ),
  },
  {
    q: t('How do I open a GGUF file?', 'GGUF dosyası nasıl açılır?'),
    a: t(
      'To chat with the model, load the file in LM Studio, start it with llama.cpp (llama cli -m model.gguf, llama-cli in older versions), or import it into Ollama with a Modelfile whose first line is FROM ./model.gguf. To see what is inside, open it on this page. The page takes files up to 512 MB. Of a larger model the start is enough: head -c 50000000 model.gguf > head.gguf keeps the metadata and the tensor list, and the page then says that the weights are missing.',
      'Modelle sohbet etmek için dosyayı LM Studio’da yükleyin, llama.cpp ile başlatın (llama cli -m model.gguf, eski sürümlerde llama-cli) ya da ilk satırı FROM ./model.gguf olan bir Modelfile ile Ollama’ya aktarın. İçinde ne olduğunu görmek için bu sayfada açın. Sayfa 512 MB’a kadar dosya açar. Daha büyük bir modelin baş tarafı yeter: head -c 50000000 model.gguf > bas.gguf komutu meta veriyi ve tensör listesini korur; sayfa bu durumda ağırlıkların eksik olduğunu söyler.',
    ),
  },
  {
    q: t('What does Q4_K_M mean in a GGUF file name?', 'GGUF dosya adındaki Q4_K_M ne demek?'),
    a: t(
      'Q4 means that most weights are stored in 4 bits. K names the packing: 256 weights share a block, and the scales inside the block are packed too. M, for medium, says how many tensors get a better type; S gives fewer of them and L more. A Q4_K_M file is therefore a mix: most tensors are Q4_K, some are Q5_K or Q6_K, and small ones stay F32. Llama 3.1 8B comes to 4.89 bits per weight and 4.9 GB this way.',
      'Q4, ağırlıkların çoğunun 4 bitle saklandığını söyler. K paketleme yöntemidir: 256 ağırlık bir bloğu paylaşır, bloğun içindeki ölçekler de paketlenir. M (medium, orta) kaç tensörün daha iyi bir türle saklandığını anlatır; S’de bunlar daha az, L’de daha çoktur. Yani Q4_K_M dosyası bir karışımdır: tensörlerin çoğu Q4_K, bazıları Q5_K ya da Q6_K olur, küçükler F32 kalır. Llama 3.1 8B bu yolla ağırlık başına 4,89 bit ve 4,9 GB tutar.',
    ),
  },
  {
    q: t('How do I see the quantization and metadata of a GGUF file?', 'GGUF dosyasının kuantizasyonunu ve meta verisini nasıl görürüm?'),
    a: t(
      'Open it here and read general.file_type for the type of most tensors, then the Type field of each tensor for the exact one. The keys that end in context_length and block_count give the context size and the number of layers. In a terminal, pip install gguf brings the command gguf-dump, which prints the same list.',
      'Dosyayı burada açın: general.file_type çoğu tensörün türünü, her tensörün Tür alanı da kesin türü gösterir. context_length ve block_count ile biten anahtarlar bağlam boyutunu ve katman sayısını verir. Terminalde pip install gguf ile gelen gguf-dump komutu aynı listeyi yazdırır.',
    ),
  },
  {
    q: t('Is it safe to download a GGUF file?', 'GGUF dosyası indirmek güvenli mi?'),
    a: t(
      'Safer than a PyTorch .pt or .bin file, because loading it does not run code from the file: it is numbers and text. Two risks remain. The program that reads it can have bugs, so keep it up to date. And tokenizer.chat_template is a small Jinja program: in 2024 a hole in llama-cpp-python (CVE-2024-34359) let such a template run commands. The template is shown on this page as text.',
      'PyTorch’un .pt ya da .bin dosyasından daha güvenlidir; çünkü yüklenirken dosyadan kod çalışmaz: içinde sayılar ve metin vardır. Geriye iki risk kalır. Dosyayı okuyan programda hata olabilir; programı güncel tutun. Bir de tokenizer.chat_template küçük bir Jinja programıdır: 2024’te llama-cpp-python’daki bir açık (CVE-2024-34359) böyle bir şablonun komut çalıştırmasına izin veriyordu. Bu sayfa şablonu metin olarak gösterir.',
    ),
  },
  {
    q: t('What is the difference between GGUF and safetensors?', 'GGUF ile safetensors arasındaki fark nedir?'),
    a: t(
      'A safetensors file holds only tensors; the settings and the vocabulary are in separate JSON files next to it. It is the usual form for training and for PyTorch. A GGUF file holds all of that in one file and adds the block types of ggml, such as Q4_K. A model is usually published as safetensors and then converted to GGUF to run on a home computer.',
      'safetensors dosyası yalnızca tensörleri tutar; ayarlar ve sözcük dağarcığı yanındaki ayrı JSON dosyalarındadır. Eğitimde ve PyTorch’ta alışılmış biçim budur. GGUF bunların hepsini tek dosyada tutar ve ggml’nin Q4_K gibi blok türlerini ekler. Bir model çoğunlukla safetensors olarak yayımlanır, sonra ev bilgisayarında çalıştırmak için GGUF’a dönüştürülür.',
    ),
  },
  {
    q: t('Why does llama.cpp say “invalid magic characters”?', 'llama.cpp neden “invalid magic characters” hatası veriyor?'),
    a: t(
      'The file does not start with the letters GGUF. If the message shows “vers”, the file is not the model but a Git LFS pointer, a text of about 130 bytes: run git lfs pull or download the file again. If it shows “<!DO”, a web page was saved instead. A download that stopped halfway still has the letters; the loader then complains about the data, and this page shows where the file ends.',
      'Dosya GGUF harfleriyle başlamıyordur. İletide “vers” yazıyorsa elinizdeki model değil, yaklaşık 130 byte’lık bir Git LFS işaretçisidir: git lfs pull çalıştırın ya da dosyayı yeniden indirin. “<!DO” yazıyorsa model yerine bir web sayfası kaydedilmiştir. Yarıda kalan bir indirmede harfler yerindedir; yükleyici o zaman veriden yakınır, bu sayfa da dosyanın nerede bittiğini gösterir.',
    ),
  },
];
