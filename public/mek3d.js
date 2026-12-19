// 3D Mekanizma kataloğu: düzenekler (rig), parçalar, kameralar, hareket/efekt/işaret — sunucu (Claude istemi, doğrulama) ve arayüz ortak kullanır
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.MEK3D = f(); })(this, function () {
  const ORTAK = {
    hareket: { dur: 'durur (aci verilirse o açıya yavaşça döner)', yavas: 'yavaş döner (her parça seçilebilir)', calis: 'normal çalışır', hizli: 'hızlı çalışır', yarim_tur: 'yarım tur döner ve durur', ileri_geri: 'ileri geri sallanır (elle denenir gibi)', rolanti: 'çok hızlı (rölanti/devir)' },
    isaret: { soru: 'kırmızı soru işareti', carpi: 'kırmızı çarpı (olmaz/yanlış)', tik: 'yeşil tik (doğru)', ok_yukari: 'yukarı ok', ok_asagi: 'aşağı ok', don: 'dönme oku' },
  };
  const RIGS = {
    motor: {
      ad: '4 zamanlı motor', ikon: '⚙️',
      aciklama: 'Kesit (ön yarısı açık) tek silindirli motor; parçalar sırayla kurulur, sonra 4 silindire çıkılabilir.',
      parcalar: {
        taban: 'montaj tabanı ve krank yatakları (genelde ilk)', krank: 'krank mili (dönen kol)', silindir: 'silindir bloğu + kafa (kesit)', piston: 'piston (segmanlı)', biyel: 'biyel kolu (pistonu kranka bağlar)',
        teker: 'krank ucundaki teker (dönüş hareketi)', fisek: 'piston üstünde fitilli fişek (ilk denemeler için; patlama efektiyle kullan)', enjektor: 'yakıt enjektörü (benzin püskürtür)', buji: 'buji (kıvılcım)',
        emme_supabi: 'emme supabı (mavi) — eklenince enjektör kalkar', egzoz_supabi: 'egzoz supabı (kırmızı)', yaylar: 'supap yayları', emme_borusu: 'emme borusu (solda)', egzoz_borusu: 'egzoz borusu (sağda)',
        eksantrik: 'eksantrik (kam) mili — supapları iter', triger: 'triger dişlileri + kayışı (krank ↔ eksantrik)', silindirler: '2., 3., 4. silindirler + uzun krank + manifoldlar (4 silindirli motor)', triger4: '4 silindirli motorun trigeri (silindirler ile birlikte ekle)',
      },
      kameralar: { genel: 'tüm motor, 3/4 açı', yakin: 'yanma odası ve piston yakın', kesit: 'karşıdan kesit görünüşü', ust: 'kafa: supaplar, yaylar, eksantrik', alt: 'krank ve biyel', teker: 'teker tarafı', triger: 'triger kayışı tarafı', uzak: 'uzaktan geniş', dort: '4 silindir genel', dort_yakin: '4 silindir yakın' },
      efekt: { yok: 'efekt yok', karisim: 'odayı turuncu yakıt-hava karışımı doldurur', kivilcim: 'buji kıvılcımı çakar', patlama: 'kıvılcım + alev patlaması + duman', yanma: 'karışım ateşlenir, alev ve duman', duman: 'odada gri egzoz dumanı', dongu: 'tam 4 zaman döngüsü (emme karışımı, sıkıştırma, ateşleme, egzoz dumanı); hareket calis/yavas ile' },
      alanlar: { sayac: 'bool', sayac_yazi: 'str', ates_sirasi: 'bool', aci: 'num' },
      ozel: '"sayac": true → üstte tur sayacı ve o anki zamanın adı (1 EMME, 2 SIKIŞTIRMA, 3 ATEŞLEME, 4 EGZOZ; "sayac_yazi" ile kendi yazın). "ates_sirasi": true → 4 silindirde 1-3-4-2 ateşleme sırası göstergesi. "aci": 0–720 (hareket "dur" iken krank o açıya gelir: 0 üst ölü nokta, 180 alt ölü nokta).',
    },
    fren: {
      ad: 'Disk fren sistemi', ikon: '🛑',
      aciklama: 'Teker, disk, kaliper ve balatalar; hidrolik hortumla ana merkeze, servo ve pedala bağlı. ABS halkası ve beyni eklenebilir.',
      parcalar: {
        taban: 'montaj tabanı ve aks (genelde ilk)', teker: 'teker (dışta)', gobek: 'tekerlek göbeği ve bijonlar', disk: 'havalandırmalı, delikli fren diski', kaliper: 'kaliper (kırmızı kıskaç)', balatalar: 'iki fren balatası (diskin iki yanında)',
        fren_pistonu: 'kaliper pistonu (balatayı iter)', hortum: 'fren hortumu (hidrolik hat)', ana_merkez: 'ana merkez + hidrolik yağ deposu', servo: 'fren servosu (vakum yardımı)', pedal: 'fren pedalı', abs: 'ABS dişli halkası, sensör ve ABS beyni',
      },
      kameralar: { genel: 'tüm sistem', yakin: 'disk ve kaliper yakın', disk: 'disk yüzü', kaliper: 'kaliper üstten yakın (balatalar)', hortum: 'hortum boyunca', pedal: 'pedal, servo, ana merkez', teker: 'teker tarafı', abs: 'ABS halkası ve sensör', uzak: 'uzaktan geniş' },
      efekt: { yok: 'efekt yok', fren: 'pedala basılır: hidrolik akar, balatalar diski sıkar, teker yavaşlar', basinc: 'hidrolik yağın hortumda akışı (basınç)', isinma: 'frenleme + disk kızarır (ısı)', surtunme: 'frenleme + balatada kıvılcım', kilit: 'teker bir anda kilitlenir (ABS yoksa)', abs: 'ABS: fren saniyede birçok kez bırakılıp basılır, ışık yanıp söner' },
      ozel: '"hiz_goster": true → üstte tekerin hız göstergesi (km/sa) yavaşlamayı gösterir. Teker dönmesi için hareket "calis" ya da "hizli" seç; fren efektleri tekeri kendisi yavaşlatır.',
      alanlar: { hiz_goster: 'bool' },
    },
    sanziman: {
      ad: 'Debriyaj + manuel şanzıman', ikon: '🕹️',
      aciklama: 'Motor, volan, debriyaj diski ve baskı plakası; giriş mili, ara mil, çıkış mili, kavrama manşonları, vites kolu ve geri vites dişlisi; çıkışta teker.',
      parcalar: {
        taban: 'montaj tabanı (genelde ilk)', motor: 'motorun ucu (krank çıkışı)', volan: 'volan (marş dişlisiyle)', debriyaj_diski: 'debriyaj diski (balatalı)', baski_plakasi: 'baskı plakası + diyafram yay', debriyaj_catali: 'debriyaj çatalı ve rulmanı',
        giris_mili: 'giriş mili + sabit dişlisi', ara_mil: 'ara mil (dişli grubu)', cikis_mili: 'çıkış mili + boşta dönen vites dişlileri', kavramalar: 'kavrama manşonları (senkromeç)', vites_kolu: 'vites kolu + çatallar', geri_dislisi: 'geri vites ara dişlisi', kutu: 'şanzıman gövdesi (arka yarı)', teker: 'çıkıştaki teker',
      },
      kameralar: { genel: 'tüm düzenek', debriyaj: 'volan ve debriyaj', disliler: 'dişliler yakın', kol: 'vites kolu ve çatallar', ust: 'üstten', cikis: 'çıkış mili ve teker', kesit: 'karşıdan kesit', uzak: 'uzaktan geniş' },
      efekt: { yok: 'efekt yok', akis: 'gücün geçtiği dişliler parlar (güç akışı)', surtunme: 'debriyaj kaydırma kıvılcımı' },
      ozel: '"vites": 0 (boş), 1, 2, 3, 4 ya da "R" (geri) — manşon kayar, kol hareket eder, çıkış hızı değişir. "debriyaj": "bas" (motor ile şanzıman ayrılır), "birak", "yarim" (kaydırma). Vites değiştirirken önce "debriyaj":"bas", sonra yeni vites, sonra "birak". Motorun dönmesi için hareket "calis". Vites seçiliyken üstte vites adı ve oranı yazar ("vites_goster": false ile kapat).',
      alanlar: { vites: [0, 1, 2, 3, 4, 'R'], debriyaj: ['bas', 'birak', 'yarim'], vites_goster: 'bool' },
    },
    diferansiyel: {
      ad: 'Diferansiyel', ikon: '🔁',
      aciklama: 'Kardan mili ve pinyon, ayna dişli, kafes, uydu dişliler, yan dişliler, akslar ve iki teker; virajda tekerlerin farklı hızda dönmesini gösterir.',
      parcalar: { taban: 'montaj tabanı (genelde ilk)', kardan: 'kardan mili (motordan gelir)', pinyon: 'pinyon dişlisi', ayna: 'ayna (çember) dişli', kafes: 'diferansiyel kafesi', uydular: 'uydu (planet) dişliler', yan_disliler: 'iki yan dişli', akslar: 'sol ve sağ aks', tekerler: 'iki teker', kutu: 'diferansiyel gövdesi (arka yarı)' },
      kameralar: { genel: 'tüm düzenek', yakin: 'dişliler yakın', ust: 'üstten', uydular: 'uydu dişlileri çok yakın', kardan: 'kardan ve pinyon', tekerler: 'iki teker birlikte', sol: 'sol teker', sag: 'sağ teker', uzak: 'uzaktan geniş' },
      efekt: { yok: 'efekt yok', akis: 'gücün geçtiği dişliler parlar' },
      ozel: '"viraj": "duz" (iki teker aynı hız, uydular dönmez), "sol" (sola dönüş: sol teker yavaş, sağ hızlı), "sag", "kayma" (bir teker boşta kayar: o teker iki kat hızlı, diğeri durur — diferansiyelin zayıf yanı). "hiz_goster": true → üstte iki tekerin hız yüzdesi. Dönmesi için hareket "calis" ya da "yavas".',
      alanlar: { viraj: ['duz', 'sol', 'sag', 'kayma'], hiz_goster: 'bool' },
    },
  };
  const valid = r => RIGS[r] ? r : 'motor';
  return { RIGS, ORTAK, valid };
});
