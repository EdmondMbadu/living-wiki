# Alter Ego souvenir designs

The creator's **Souvenir design** section is shared by Add and Edit Alter Ego Talking Card. The current default remains the classic frame and art direction. Existing custom `portraitStyle` text is interpreted as a custom design with the classic frame, so reopening an old card does not reset its styling.

Optional `design` settings select default/custom mode, classic/artwork-coordinated frame colors, and a managed `{boardId,id}` reference. Written direction remains in `portraitStyle`; an image-only custom design is supported. The shared normalizer preserves these settings through card saves and the existing text draft store.

`alterEgoDesign` is an authenticated creator callable with upload/read/preview actions. It verifies board edit access, normalizes uploads with the existing image preparation helper, and stores immutable JPEG pixels in private `alter-ego-designs/{boardId}/{digest}.jpg` objects. It does not fetch arbitrary remote image URLs. References remain separate from host avatars and visitor photos. Legitimate same-owner, same-team and published-reference board copies can reuse their source reference; other private-board references are rejected.

At visitor-session creation, the approved reference is copied into that session's private folder. Editing the card or removing the creator reference afterward does not change the ongoing session. The generation worker passes the visitor photo as likeness input and the optional reference as style input, with the same references retained on Nano Banana fallback. The existing adapter's prior single-image and text-only calling conventions remain supported.

Classic rendering is unchanged. Custom matching colors are derived from the generated portrait; names, stats and logos are still rendered deterministically on both sides. The resolved palette is stored with the result and used by branding refreshes and email retries. Both the original visitor photo and the session's style-reference copy are deleted after successful processing. Existing expiry/deletion cleanup covers interrupted private sessions. The persistent creator reference is a reusable design asset, not a visitor photo.

**Test this style** explicitly generates a fictional adult example and the real front/back layout. Saving settings and opening the editor do not generate samples. Samples never create a visitor session or send an email. Upload and generation limits are enforced per creator. Reference loading, uploads and sample creation show progress; pending or invalid designs cannot be saved, and failed replacements preserve the preceding design.

Validation commands:

- `npm run test:alter-ego`
- `npm --prefix functions run build`
- `node --test functions/scripts/test-alter-ego.cjs functions/scripts/test-alter-ego-design.cjs`
- `node scripts/run-firestore-rule-tests.mjs tests/firestore/alter-ego.integration.test.mjs tests/firestore/talking-card.integration.test.mjs tests/firestore/event-guide.integration.test.mjs tests/firestore/board-memory.integration.test.mjs tests/firestore/talking-card-transfer.integration.test.mjs`
- `node functions/scripts/check-alter-ego-design-live.cjs --live` explicitly makes two provider calls using a fictional example; artifacts go under ignored `tmp/alter-ego-design-check/`.

The default layout thumbnail is a deterministic placeholder, rebuilt with `node functions/scripts/build-alter-ego-default-preview.cjs` after compiling functions. It is not a visitor photograph or a generated result.
