# Birlikte İzle

Herkes adıyla giriş yapar. Odayı yalnızca yönetici açar; diğerleri kodla katılır. Bunny’deki film aynı anda izlenir. Filmi yalnızca yönetici başlatır, durdurur ve sarar. Herkes kendi sesini ayarlar ve sohbet eder.

## Çalıştır

Node.js 18 veya daha yenisi gerekir.

`start.bat` dosyasına çift tıkla, ya da:

```bash
npm install
npm start
```

Bu bilgisayarda: [http://localhost:3000](http://localhost:3000)

Aynı Wi-Fi’daki telefonlar için konsolda yazan `Aynı ağ` adresini aç. Windows güvenlik duvarı sorarsa Node’a özel ağlarda izin ver.

## Bunny bağlantısı

Oynatıcı sayfası ve iframe adresi kullanılmaz. Tarayıcının süreye erişebildiği dosya adresi gerekir.

Bunny Stream’de videoyu aç, kütüphanedeki pull zone adresini al (`vz-xxxx.b-cdn.net`) ve video kimliğini ekle:

- HLS: `https://vz-xxxx.b-cdn.net/VIDEO_ID/playlist.m3u8`
- MP4: `https://vz-xxxx.b-cdn.net/VIDEO_ID/play_720p.mp4`

MP4 adresi için kütüphane ayarında MP4 Fallback açık olmalı. Bunny Storage kullanıyorsan dosyanın doğrudan pull zone linkini yapıştır: `https://alanadin.b-cdn.net/film.mp4`.

Token koruması açıksa imzalı adresin tamamını yapıştır. Süre, film bitmeden dolmasın. Hotlink koruması açıksa bu sitenin adresine izin ver. Stream CDN’inde CORS varsayılan olarak açıktır; Storage pull zone’da CORS kapalıysa aç.

## Odada

1. Herkes önce adıyla giriş yapar. Yönetici adı şifre ister.
2. Yönetici odayı oluşturur. Davet linkini veya 6 haneli kodu paylaşır.
3. Yönetici oynatır. Herkes sunucudaki süreye kilitlenir; geride kalan veya öne geçen oynatıcı kendini eşitler.
4. İzleyici oynatma düğmesini, sarma çubuğunu ve kısayolları kullanamaz.
5. Sohbet anlıktır. Ses ve tam ekran kişiye özeldir.

Oda kayıtları `data/rooms.json` içindedir. O dosyayı paylaşma. Sunucu kapanırsa film, kaldığı yerin yakınında duraklar; herkes çıkınca da durur. Yönetici oturumu sunucu yeniden açılınca yenilenir.

## Render’a koyma

Film Bunny’de durur. Render yalnızca odayı, sohbeti ve eşitlemeyi taşır.

1. Projeyi bir GitHub deposuna gönder.
2. [Render](https://render.com) hesabıyla **New + Blueprint** de ve bu depoyu seç. `render.yaml` servisi kurar.
3. Adres `https://….onrender.com` olur. Bunny’de hotlink açıksa bu adrese izin ver.

Ücretsiz planda kimse 15 dakika bağlı kalmazsa servis uyur. Uyanması yaklaşık bir dakika sürer ve oda kaydı silinir. Film izlenirken bağlantı açık kaldığı için uyumaz. Ayda 750 ücretsiz saat vardır; gece boyunca açık tutarsan bu hak biter. Sürekli açık kalsın istersen panelden en küçük ücretli plana geç. O plan ayda 7 dolardır ve uyumaz.
