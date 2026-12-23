# دليل الطريق

تطبيق ويب للملاحة بالسيارة: عرض ثلاثي الأبعاد، وتوجيه صوتي بالعربية، وبحث، وإعادة حساب الطريق.

يحتاج رابط https حتى يعمل الـGPS. لا يعرض الزحام المباشر، ووقت الوصول تقديري.

- `app.js`: كل منطق التطبيق، وعناوين الخدمات في أعلاه.
- `index.html`: الواجهة والتنسيق.
- `structures.js`: مجسمات الكباري والأنفاق.
- `places.js` و`places/`: أكثر من 140 ألف مكان في السعودية، والبحث فيها.
- `sw.js`: حفظ ملفات التطبيق على الجهاز.

الخريطة من OpenFreeMap وبيانات OpenStreetMap، والمسارات من OSRM وValhalla، والبحث من Photon وNominatim. تُرسل إحداثيات موقعك ووجهتك إلى هذه الخدمات لحساب الطريق.

الأماكن من [Overture Maps](https://docs.overturemaps.org/attribution/) إصدار 2026-12-16.0 (Meta وMicrosoft بترخيص CDLA-Permissive-2.0، وFoursquare بترخيص Apache 2.0، وAllThePlaces بترخيص CC0).

رخص المكتبات في مجلد `licenses`.
