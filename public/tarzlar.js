// Görsel tarz kataloğu: sunucu (YouTube/Podcast), arayüz ve çizici (render/kukla/tarz.mjs) aynı listeyi kullanır.
// Tarzlar kodla çizilir (ek API maliyeti yok). "prompt": yapay zekâ çizimi gerekirse tarza uyan istem eki.
// "kukla": kukla videolarına (Podcast kukla, skeç) renk/doku/film efekti olarak da uygulanabilir.
(function (root, factory) { const T = factory(); if (typeof module === 'object' && module.exports) module.exports = T; else root.TARZLAR = T; })(this, function () {
  const GRUPLAR = [['temel', 'Temel'], ['teknik', 'Teknik ve mühendislik'], ['anlatim', 'Anlatım (tahta, defter)'], ['resim', 'Resim ve baskı'], ['grafik', 'Grafik tasarım'], ['film', 'Film ve ekran']];
  const L = [
    ['varsayilan', 'temel', 'Varsayılan (siyah, kanal rengi)', 'Siyah zemin, ince ızgara, kanal renginde vurgu', '', true],
    ['blueprint', 'teknik', 'Mavi kopya (Blueprint)', 'Mavi zemin, beyaz teknik çizgiler, ölçü ızgarası; fotoğraflar çizgi çizime dönüşür', 'technical blueprint drawing, thin white lines on deep blue paper, engineering schematic, orthographic', false],
    ['teardown', 'teknik', 'Parçalarına ayrılmış (Exploded)', 'Açık zemin, ölçü okları, turuncu vurgu; parçalarına ayrılmış görünüm', 'exploded view technical illustration, parts separated along an axis, clean black line art on white', false],
    ['kesit', 'teknik', 'Kesit çizimi (Cutaway)', 'Taralı kesit zemini, kırmızı kesit vurgusu; içini gösteren çizimler', 'cutaway cross-section technical illustration, interior visible, hatched cut surfaces, clean line art', false],
    ['renk_kodlu', 'teknik', 'Renk kodlu mekanizma', 'Koyu zemin; her sahne farklı renk kodunda (kırmızı, mavi, sarı, yeşil)', 'color-coded mechanism diagram, each part a different flat color, dark navy background', false],
    ['kilavuz', 'teknik', 'Talimat kılavuzu', 'Beyaz zemin, kalın siyah çizgiler, numaralı adımlar (montaj kitapçığı)', 'instruction manual line drawing, simple bold black outlines, white background, assembly step', false],
    ['izometrik', 'teknik', 'İzometrik infografik', 'İzometrik ızgara, yüzen küpler, düz renkler', 'isometric infographic illustration, flat clean colors, 30 degree isometric view', false],
    ['beyaz_tahta', 'anlatim', 'Beyaz tahta', 'Beyaz tahta, el yazısı, kırmızı/mavi kalem, titreyen çizgiler', 'whiteboard marker sketch, simple black marker drawing on white', false],
    ['kara_tahta', 'anlatim', 'Kara tahta (tebeşir)', 'Yeşil kara tahta, tebeşir yazı ve tozu', 'chalk drawing on a green blackboard, white chalk lines', true],
    ['sketchnote', 'anlatim', 'Sketchnote (noktalı defter)', 'Noktalı defter, el yazısı, renkli kalem vurguları', 'sketchnote doodle illustration, hand drawn, colored pens on dotted paper', false],
    ['marker', 'anlatim', 'Kâğıda marker', 'Kâğıt üstüne kalın marker, fosforlu kalem şeritleri', 'thick marker drawing on paper, bold hand drawn lines, highlighter accents', false],
    ['defter', 'anlatim', 'Kareli defter', 'Kareli defter sayfası, kırmızı kenar çizgisi, mavi tükenmez', 'ballpoint pen doodle on graph paper notebook', false],
    ['suluboya', 'resim', 'Suluboya', 'Suluboya kâğıdı dokusu, yumuşak renk lekeleri', 'watercolor painting, soft washes, visible paper texture', true],
    ['pastel', 'resim', 'Pastel boya resimli kitap', 'Pastel boya dokusu, çocuk kitabı renkleri', 'crayon drawing, children picture book illustration, waxy texture', true],
    ['risograph', 'resim', 'Risograph baskı', 'İki renk mürekkep (mavi + pembe), kayık baskı, gren', 'risograph print, two ink colors blue and fluorescent pink, grainy, slight misregistration', true],
    ['halftone', 'resim', 'Halftone dosya', 'Fotokopi noktaları, daktilo yazı, kırmızı damga', 'halftone photocopy, newspaper dots, black ink on aged paper', true],
    ['gravur', 'resim', 'Bakır gravür', 'Krem kâğıt, ince tarama çizgileri, süslü çerçeve, sepya', 'copperplate engraving illustration, fine cross-hatching, 19th century book plate', true],
    ['oyma', 'resim', 'Ahşap oyma baskı (Woodcut)', 'Kalın siyah oyma çizgiler, krem kâğıt, kırmızı ikinci renk', 'woodcut print, bold black carved lines, high contrast', true],
    ['popart', 'resim', 'Pop Art', 'Sarı zemin, büyük kırmızı noktalar, kalın siyah kontur', 'pop art comic style, Ben-Day dots, bold black outlines, saturated colors', true],
    ['kolaj', 'resim', 'Kolaj (Vox tarzı)', 'Yırtık kâğıt katmanlar, arka planı kesilmiş eski fotoğraflar, figürün arkasında dev kırmızı başlık, el yazısı notlar, ay ışıklı gece göğü; katmanlar farklı hızda kayar', 'vintage black and white archival photograph, single clear subject, plain background', false],
    ['serigrafi', 'resim', 'Serigrafi seyahat posteri', 'Sınırlı düz renkler, katmanlı ufuk, büyük başlık', 'vintage silkscreen travel poster, flat limited palette, layered shapes', false],
    ['swiss', 'grafik', 'İsviçre grafik tasarım', 'Izgara düzeni, kırmızı blok, büyük rakamlar, sade yazı', 'swiss style graphic design, grid, bold red geometric block', false],
    ['bauhaus', 'grafik', 'Bauhaus şekilleri', 'Dönen daire, üçgen, kare; ana renkler', 'bauhaus poster, primary color geometric shapes', false],
    ['artdeco', 'grafik', 'Art Deco', 'Siyah ve altın, güneş ışınları, kademeli çerçeve', 'art deco illustration, gold lines on black, symmetrical sunburst', false],
    ['casus', 'grafik', '60\'lar casus jeneriği', 'Düz renkli zemin, kayan siyah şekiller, kesik kesik başlıklar', '1960s spy movie title sequence, flat color, black silhouette shapes', false],
    ['flash', 'grafik', 'Metin flaş kesmeleri', 'Siyah-beyaz-kırmızı dönüşümlü sahneler, dev yazılar', 'high contrast black and white graphic', false],
    ['sessiz_film', 'film', '1920\'ler sessiz film', 'Siyah-beyaz, titreyen ışık, film çizikleri, süslü ara yazı çerçevesi', '1920s silent film still, black and white, film grain', true],
    ['haber', 'film', 'Haber bülteni', 'Koyu mavi stüdyo, kırmızı alt bant, kayan yazı, CANLI rozeti', 'broadcast news graphic, studio lighting', false],
    ['crt', 'film', 'CRT terminal', 'Yeşil fosfor yazı, tarama çizgileri, yanıp sönen imleç', 'green monochrome CRT terminal screen, phosphor glow, scanlines', true],
    ['neon', 'film', 'Neon tüpler', 'Koyu tuğla duvar, parlayan pembe/mavi neon', 'neon tube sign glowing pink and cyan on dark brick wall', false],
    ['hologram', 'film', 'Hologram HUD', 'Camgöbeği hologram, dönen halkalar, tarama çizgisi', 'sci-fi hologram HUD interface, cyan glowing wireframe', false],
    ['teknoloji', 'film', 'Teknoloji (koyu + neon yeşil)', 'Siyaha yakın zemin, neon-limon vurgu, uygulama pencereleri; avatar altta ortada, altyazıda çerçeveli vurgu kelimesi', 'clean dark UI illustration, near-black background, lime green accent', false],
    ['keynote', 'film', 'Karanlık teknoloji sunumu', 'Siyah sahne, yumuşak renk ışıması, sade büyük yazı', 'minimal product keynote render, black background, soft gradient light', false],
    ['dither', 'film', '1-bit dither', 'Yalnız siyah-beyaz, piksel yazı, eski bilgisayar ekranı', '1-bit dithered black and white pixel art', true]
  ];
  const STYLES = L.map(([id, grup, ad, aciklama, prompt, kukla]) => ({ id, grup, ad, aciklama, prompt, kukla }));
  const BY = Object.fromEntries(STYLES.map(s => [s.id, s]));
  return { GRUPLAR, STYLES, BY, valid: id => (BY[id] ? id : 'varsayilan') };
});
