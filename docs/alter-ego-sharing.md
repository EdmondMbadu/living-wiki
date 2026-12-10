# Alter Ego image sharing and card sides

Private results and expanded board souvenirs use the same Front / Back / Both sides viewer. Front and Back explicitly select a side. Clicking the card or Turn card over rotates it. Combined images remain available for downloads and email, and reduced-motion preferences disable the animation.

The shared Share panel prepares an actual image File before enabling Share image, preserving the browser's required user gesture for `navigator.share`. Front is the default; Back and Both sides are available. Board souvenirs load original PNGs on demand. When a combined image is absent, the browser places both original 720×1000 sides into a single 1488×1048 PNG without cropping, regeneration or changing the logos.

Native sharing is attempted only if `navigator.canShare({files})` supports the file. Cancellation is reported without a download or false success message. Unsupported browsers download the file and explain that it should be uploaded in the chosen app. Download, Copy caption and a public card link are separate actions. A successful native handoff is not described as a published social post.

Public/unlisted published cards expose a canonical `/share/alter-ego/{publicationId}` URL. The new Hosting rewrite serves server-rendered Open Graph and Twitter metadata, a 1200×630 preview, and public front/back assets. Current publication status and board visibility are checked; changing the board to private or removing the card immediately makes the share page and images unavailable. Responses use no-store. Private originals, interview data, email and capability/removal keys never enter share markup.

Platform buttons explicitly share a link with an image preview. Image files are shared through the OS sheet where available, or uploaded manually after downloading. Instagram/TikTok instructions explain this distinction. The image export remains available to authorized private-card viewers, without creating public access to their board. Only validated canonical public URLs may enter social links or copied captions; private result/removal links and arbitrary URLs are rejected.

Tests cover all display modes, actual File handoff, native cancellation, download fallback, stale response cancellation, combining both sides, public link validation, private visibility, deleted cards, metadata escaping and route/asset validation. Browser checks use fictional examples and do not publish to social accounts.

The final Hosting header rule explicitly sets `private,no-store,max-age=0` for `/share/alter-ego/**`, after the general immutable image rule. Keep this exception last: Hosting applies its custom headers to rewritten image requests too. Live verification must check the canonical Hosting image URL after a public-to-private transition, as function-only checks cannot detect a Hosting cache override.
