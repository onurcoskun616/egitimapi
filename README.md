# Eğitim Stüdyosu

Konu doğal dille yazılır; Claude içeriği hazırlar, kullanıcı onaylar; Claude sahne animasyonlarını çizer, kullanıcı önizleyip onaylar; ElevenLabs seslendirir; GitHub Actions videoyu kare kare çizip 1080×1920 / 60 FPS MP4 olarak teslim eder.

## Akış

| Durum | Ne olur |
| --- | --- |
| content_generating → content_review | Claude sahneleri ve altyazı cümlelerini yazar. Onayla / Düzelt / İptal. |
| visuals_generating → visuals_review | Claude her sahne için Canvas kodu yazar. Tarayıcıda önizleme, sahne bazında düzeltme. |
| voicing | ElevenLabs zaman damgalı TTS; sahne süreleri ve altyazı zamanları sese göre hesaplanır. |
| rendering | `render.yml` iş akışı GitHub Actions'ta çalışır, MP4'ü Supabase Storage'a yükler. |
| delivered | Video oynatılır ve indirilir. |

## Bileşenler

- `server.js` — bağımlılıksız Node 20+ sunucu (API + arayüz).
- `lib/` — Supabase REST, Claude, ElevenLabs yardımcıları.
- `public/engine.js` — çizim kütüphanesi + oynatıcı (önizleme ve render aynı dosyayı kullanır).
- `render/` — GitHub Actions render işçisi (Playwright + ffmpeg).
- Supabase projesi: `egitim-video` (tablolar: projects, versions, audio_tracks, render_jobs, usage; depo: `media`, özel).

## Render ortam değişkenleri

| Değişken | Açıklama |
| --- | --- |
| `APP_PASSWORD` | Uygulamaya giriş şifresi |
| `SUPABASE_URL` | `https://vymygihoivdfliunmbdo.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API Keys → secret (service_role) anahtarı |
| `ANTHROPIC_API_KEY` | İsteğe bağlı. Varsa Claude API doğrudan kullanılır; yoksa Claude adımları GitHub Actions'ta abonelikle çalışır |
| `CLAUDE_MODEL` | İsteğe bağlı, varsayılan `claude-opus-5-5` |
| `ELEVENLABS_API_KEY` | ElevenLabs anahtarı |
| `ELEVENLABS_VOICE_ID` | Varsayılan ses kimliği |
| `ELEVENLABS_MODEL` | İsteğe bağlı, varsayılan `eleven_multilingual_v2` |
| `GITHUB_TOKEN` | Bu depoda Actions: Read and write izinli ince ayarlı (fine-grained) token |
| `GITHUB_REPO` | İsteğe bağlı, varsayılan `onurcoskun616/egitimapi` |

## GitHub sırları

| Sır | Açıklama |
| --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` ile üretilen abonelik jetonu. İçerik ve sahne kodu `generate.yml` iş akışında bu jetonla üretilir |

Render ve generate işleri tek kullanımlık jetonla uygulamadan veriyi alır; videolar imzalı bağlantıyla yüklenir.

## Sinematik film modülü (yalnızca yönetici)

`/sinema` sayfası (menüde **🎬 Sinema**): konu yazılır; senaryo ve karakterler (Claude) → karakter referans görselleri (fal.ai) → sahne planı (Claude) → karakter referanslı sahne kareleri (fal.ai) → anlatım ve müzik (ElevenLabs) → görselden video klipler (fal.ai: Kling / Veo / Hailuo / Seedance) → kurgu (`sinema.yml` + `render/sinema.mjs`, ffmpeg) → MP4. Her aşamada onay, düzenleme ve tek öğe yeniden üretme; isteğe bağlı tam otomatik.

- Kod: `lib/sinema.js` (aşama motoru + `/api/sinema/*`), `lib/sinema-prompts.js`, `public/sinema.{html,js,css}`.
- Tablo: `sinema_projects` — kendi sunucuda açılışta `deploy/sinema.sql` psql ile otomatik uygulanır.
- Claude adımları `generate.yml` (gen_tasks, kind `sinema`); kurgu `gen_tasks` kind `sinema_edit`.
- Dosyalar depolamada `sinema/<proje>/...` altında; anahtarlar ortak (`FAL_KEY`, `ELEVENLABS_API_KEY`, `GITHUB_TOKEN`). Model ve kurgu ayarları `settings` tablosunda `key='sinema'`.

### Araştırma (Sinema → Araştırma, yalnızca yönetici)

Uzun bir dizi bölümünün tarihî olayları filme geçmeden önce kaynağa dayalı hazırlanır:

| # | Aşama | Kim yapar |
| --- | --- | --- |
| 1 | Kaynak araştırması | 6 ajan paralel, web araması açık: Osmanlı · Mısır/Arap · Avrupa · Levant/Balkan · Dönemin dünyası (aynı yıllarda ilgili ülkelerdeki olaylar: doğrudan etki / dolaylı / eş zamanlı, anlatıma ekleme önerisiyle) · Tarih yazımı (tarihçilerin farklı yorumları → kapanış notu) |
| 2 | Olay kartları | Hakem: raporları birleştirir, dönem olaylarını "bağlam kartı" yapar, kesinlik verir (kesin / rivayet / tartışmalı), kaynaksız iddiaları çıkarır |
| 3 | Bölüm senaryosu | Senarist: yalnızca onaylı kartlarla, dizi kurallarına göre ("-dı" / "-mış") |
| 4 | Tarih kontrolü | Dört ajan paralel: bağımsız tarih editörü (kartsız iddia, kip, sayı, tarih, kronoloji, dönem) · süreklilik (öbür bölümlerle ölüm/yaş/unvan/görünüş çelişkileri) · isim ve telaffuz (yazım birliği + seslendirme sözlüğü) · YouTube paketleme (başlık, kapak, kanca, açıklama + kaynakça, bölüm zamanları) |
| 5 | Film projeleri | Her perde tek tıkla Sinema filmi olur; senaryo ve sahne planı istemleri kaynak kartlarına bağlı kalır |

- Kod: `lib/arastirma.js` (aşamalar + `/api/sinema/arastirma*`), `lib/arastirma-prompts.js` (ajan istemleri ve dizi kuralları), `public/arastirma.js`.
- Tablo: `sinema_arastirma` — kendi sunucuda açılışta `deploy/arastirma.sql` ile otomatik kurulur.
- Ajanlar `generate.yml`'de `web: true` istemlerle çalışır (yalnızca WebSearch/WebFetch; ajan başına en fazla 80 adım ve 75 dk). `generate.yml` zaman aşımı 100 dk.

### Portre ajanı (Sinema → film → Senaryo ve karakterler)

Filmdeki ünlü tarihî kişiler için doğruluğu kayıtlı, serbest lisanslı dönem portrelerini önerir ve "referans olarak kullanılsın mı?" diye sorar.

- Kişi Wikidata'da aranır: insan olmalı, en az 5 dilde maddesi olmalı (ünlü), filmin yılında yaşıyor olmalı. Kurgusal karakterler ve ekranda görünmeyen anlatıcılar atlanır.
- Portreler Wikidata ana görseli ve Wikimedia Commons kategorisinden gelir; yalnızca kamu malı / CC lisanslı JPG-PNG'ler, imza, arma, heykel, harita gibi görseller hariç; filmin yılına yakın olanlar önce.
- Onaylanan portre `sinema/yuklenen/` altına indirilir ve karakterin referansı olur (karakter onu filmin tarzında yeniden çizer); kaynak, sanatçı, tarih ve lisans karakterde saklanır.
- Kod: `lib/sinema-portre.js`; arayüz: `public/sinema.js` → `portreAjani`.


### Film yardımcı ajanları (Sinema)

- **Kostüm ve teçhizat ajanı** — tarihî filmlerde (araştırma kaynaklı ya da 1950 öncesi) senaryodan sonra karakter tariflerini, sahne planından sonra sahne tariflerini döneme göre denetler ve düzeltir (fes, bayrak, üniforma, silah, gemi, ışık). Düzeltilenler kartlarda 🧵 notuyla görünür.
- **İsim ve telaffuz ajanı** — sahne planındaki sözlerden telaffuz sözlüğü çıkarır (`yazım = okunuş`); seslendirmede kullanılır, altyazıda özgün yazım kalır (`lib/tr-sayi.js` → `speakable(text, lexicon)`). Araştırmadan gelen filmler bölümün sözlüğüyle başlar.
- **Mekân ajanı** — filmdeki tarihî mekânlar için filmin yılına yakın (−80/+40 yıl), serbest lisanslı gravür, tablo ve haritaları Wikidata + Commons'tan önerir; onaylanan görsel filmin mekânı olur (`lib/sinema-mekan.js`).
- **Çeviri ve altyazı ajanı** — bitmiş filmden Türkçe (ücretsiz), İngilizce ve Arapça (Claude çevirir) SRT; zamanlar kurgunun gerçek zaman çizelgesinden (`render/sinema.mjs` → `timeline`).
- İstemler: `lib/ajan-prompts.js`.

## Podcast Stüdyosu (yalnızca yönetici)

`/podcast` sayfası (menüde **🎙️ Podcast**): iki sunuculu (varsayılan Eray ve Onur) sohbet podcast'i üretir.

1. **Senaryo** — konu yazılır; Claude `generate.yml`'de (kind `podcast`, web araması açık) güncel bilgileri doğrulayarak iki sunuculu sohbeti, telaffuz sözlüğünü, kaynakları ve "yayından önce doğrula" listesini yazar. Ya da hazır metin yapıştırılır (`ERAY: …` / `ONUR: …`, `SES 1:` / `SES 2:` de olur).
2. **Onay** — her konuşma satırı düzenlenir, sunucusu değiştirilir, satır eklenir/silinir; "Claude düzeltsin" ile serbest metinle değişiklik istenir; metin `.txt` olarak indirilebilir.
3. **Seslendirme** — her satır kendi sunucusunun ElevenLabs sesiyle (önceki/sonraki satır bağlamıyla) seslendirilir, sayılar yazıyla okunur (`lib/tr-sayi.js`), MP3'ler sunucuda ffmpeg'siz birleştirilir (satır arası sessizlik ayarlanabilir). Değişmeyen satırlar yeniden seslendirilmez; tek satır ↻ ile yeniden okutulabilir.

- Kod: `lib/podcast.js` (aşamalar, MP3 birleştirme, `/api/podcast/*`), `lib/podcast-prompts.js`, `public/podcast.{html,js}`.
- Tablo: `podcast_projects` — kendi sunucuda açılışta `deploy/podcast.sql` ile otomatik kurulur.
- Ayarlar `settings` tablosunda `key='podcast'`: sunucu adları + ElevenLabs ses kimlikleri (boşsa hesaptaki aynı adlı ses otomatik bağlanır), model, hız, kararlılık, benzerlik, stil, boşluk. Anahtar ortak: `ELEVENLABS_API_KEY`.
- Dosyalar `audio/podcast/<bölüm>/…` altında (R2 açıksa R2'de).
- **Doğal sohbet:** satır zamanlaması `p`: `n` normal · `h` hemen cevap · `o` araya girer (kısa örtüşme) · `d` duraksar. Gülme/iç çekme sesleri İngilizce v3 etiketleriyle (`[laughs]`, `[chuckles]`…); yalnızca Eleven v3 okur. "✨ Doğallaştır" mevcut senaryoyu sohbete çevirir.
- **Video:** seslendirme ElevenLabs zaman damgalı uçlarla (`/with-timestamps`) yapılır; her konuşmanın ve kelimenin son sesteki zamanı `audio.timeline`'a yazılır (`lib/podcast-align.js`). "🎬 Video oluştur": Claude ara görsel planı (konu değiştikçe başlık + görsel tarifi) → fal.ai görselleri (anahtar yoksa başlık kartları) → `podcast.yml` + `render/podcast/main.py` (Pillow + ffmpeg) 16:9 ve/veya 9:16 MP4 + kapak. Konuşan sunucunun kartı parlar ve ses dalgası oynar, altyazı kelime kelime akar. Sunucu görseli ve rengi Ayarlar'dan.
- **Karışım:** sunucuda ffmpeg varsa satırlar kırpılıp zamanlamaya göre (örtüşmeler dahil) karıştırılır ve `loudnorm` (-16 LUFS) ile MP3'e kodlanır; yoksa sırayla birleştirilir. `deploy/update.sh` ffmpeg'i yoksa kendisi kurar.
