# Automatic Alter Ego board cards

New sessions require a separate versioned acknowledgement that the finished character card and chosen display name join the originating board. The original photo, interview, email and capability keys remain private. Existing sessions without this acknowledgement remain private.

The generation worker renders once, saves its existing private result, then publishes durable PNGs and smaller JPEG previews under `alter-ego-board/{boardId}/{publicationId}/`. A server-only `alter_ego_publications` document tracks the session, removal capability hash, publication state and short processing lease. Board-facing metadata lives in `boards/{boardId}/alter_ego_cards/{publicationId}`. No visitor credentials or contact information enter that metadata.

Publishing never rewrites `board.cards`. A board edit cannot overwrite a new souvenir. A transaction checks the publication tombstone, session state and current source card before making the souvenir visible. Repeated events reuse the same publication ID. Deletion during a copy prevents publication and cleans the copied files. The scheduled retry worker recovers publication using existing renders, separately from email delivery.

The board collection is appended to the normal grid. It loads metadata in pages, fetches small front/back previews near the viewport, and fetches original PNG downloads on demand. Search filters loaded souvenirs; Load more extends the searchable set. The selected board's count includes the collection total. Cards have an explicit Flip control, full-size viewing and a direct board link. The collection refreshes periodically while visible and immediately after closing an Alter Ego experience.

All list, detail, image and admin-removal operations use an access-checked callable. Storage has no public tokens. Current board visibility is checked again after reading an image, and deleted entries cannot be read. Private boards require owner/team access. Existing Firestore and Storage default-deny rules protect these server-managed paths without new public grants.

Board owners can remove a souvenir with confirmation. The private result's Delete action removes both private and published copies. Emails and private results include a separate guest removal link that remains usable after the seven-day private result expires. Its key stays in the URL fragment and is excluded from analytics/assistant/referrer context. Opening a removal link does not delete anything; the visitor explicitly requests removal. Downloaded and emailed copies remain with recipients.

Private session expiry removes only private assets. Published board cards persist until removed. Board deletion invokes idempotent asset cleanup. Server-only tombstones remain to prevent delayed work from recreating a deleted card. Board copies, voice knowledge and generated tours/videos keep their existing content behavior; visitor portraits are not silently republished into another board or exported experience.

Checks include acknowledgement gating, two-image display, pagination, stale-response isolation, duplicate publication, concurrent board edits, image access, failure recovery, in-flight deletion, seven-day expiry, long-lived withdrawal and board cleanup. Existing Talking Card, transfer, memory, email and rendering regressions run alongside them.

An authenticated read that fails with `functions/unauthenticated` refreshes the existing Firebase ID token once, then retries that read. Permission denials and mutations are not automatically repeated. The Cloud Run invocation policy remains unchanged.
