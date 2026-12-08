# Adding a city and its local boards

The live city directory is data-driven. `PublicWikisComponent` loads public Firestore `atlases` through `AtlasService.listPublicAtlases()`. A new entry in `CITY_ATLAS_TEMPLATES` alone is only an admin creation preset and catalog presentation fallback; it does not publish a city.

Normal app creation paths are `AtlasService.createCityAtlasFromTemplate()`, `createCustomCityAtlas()`, and the authenticated `createBulkCityAtlases` callable. They check city names and slugs for duplicates. A public city needs `is_public: true`, `city_config.enabled: true`, a unique slug, and the normal owner and timestamps. Include the region, country, timezone, coordinates, Census codes and source-dated population/land-area metadata when available.

City boards live in `boards`, linked by `atlas_id`. Discovery requires all three states: `visibility: public`, `editorial_status: published`, and `city_listing_status: listed`. The `syncPublicCityBoardListing` and `syncPublicBoardSummary` triggers maintain discovery projections. Set `city_board_category` to a supported category (`food`, `places`, `local-life`, `free`, `itineraries`, or `culture`). A source URL on every card should support its actual claim. A Maps result verifies identity/location, not historical claims, menus, admission or opening hours.

## Atlantic City, New Jersey

The reviewed source manifest is [atlantic-city.json](../data/cities/atlantic-city.json). Reviewed Maps identities are in [atlantic-city-identities.json](../data/cities/atlantic-city-identities.json). It contains five editorial boards of five cards each. These curated boards have their own IDs, so they do not impersonate the seven global ten-card generation templates.

Population is the Census July 1, 2024 city estimate (38,959); land area is the 2024 Gazetteer land area (27.869495 km²), excluding water. The city centroid and codes also come from the Gazetteer. The city hero is Bruce Emmerling’s *A sunset view of the beach in Atlantic City, NJ*, licensed CC BY-SA 4.0; attribution, original image and license links are retained on the atlas.

The African American Heritage Museum card maps to its confirmed host, the Noyes Arts Garage at 2200 Fairmount Avenue. The Newtonville museum search result was rejected. The pipe-organ card maps to its host, Boardwalk Hall. The Atlantic City Experience uses its current Boardwalk Hall location. These colocated institutions are separate editorial subjects, not extra physical addresses.

The existing Atlantic City Mob & Boardwalk Empire Walking Tour is unrelated user content and is not modified by this import.

Validate locally:

```sh
node scripts/publish-atlantic-city.mjs --validate-only
```

With application-default Google credentials authorized for this project, inspect the read-only publication plan:

```sh
CITY_OWNER_UID=<existing-platform-catalog-owner> node scripts/publish-atlantic-city.mjs
```

To publish the reviewed manifest, append `--apply`. The import atomically creates the city and missing boards, records an audit event, rejects a competing city identity, and never overwrites existing documents. Rerunning it preserves subsequent editorial changes. The canonical city slug is `livingwiki-atlantic-city`, matching the app’s existing name-derived slug repair. Do not use the shorter `atlantic-city`: opening the owner workspace normalizes it back to the name-derived slug. The normal Firestore triggers populate the public listings and board summaries. No hosting deployment is necessary for a new live database city; the TypeScript preset and translations take effect in the next normal app deployment.

After publication, verify the city slug, all five canonical boards, all five `city_board_listings` projections, source links, map locations, photos, and the live city/board pages. Operator hours, prices, event access and beach conditions should be checked live rather than frozen into the cards.
