# Yu-Gi-Oh! primary images use card passwords as object keys

Each primary image is stored as `yugioh/card/image/<lang>/<password>.webp`. The YGOCDB images imported by the current workflow use the `zhs` language directory. The filename uses all eight digits of the card password. Import matches the password to the provider's image record and saves the object key and SHA-256 on the card. SHA-256 verifies the stored bytes and can version a display URL. Validated artwork changes replace the image at the same key.

**Why**

A password-based path lets an operator identify the card from its filename and follows the same pattern as Magic's print-based paths. A stable key requires cache invalidation or a versioned URL when its content changes. [ADR 0010](0010-yugioh-primary-image-is-content-addressed.md) previously used immutable content-addressed keys. The change was made before the first production image import, so it needs no file migration.
