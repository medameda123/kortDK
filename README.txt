# KortDK – modular project

Upload the contents of this folder together to the same hosting directory (for example, the Netlify publish directory).

## Structure
- `index.html` – page structure and metadata
- `css/styles.css` – page styling
- `js/app.js` – application logic
- `data/places.json` – postal-code and place lookup records
- `data/municipalities.geojson` – municipality boundaries
- `data/regions.geojson` – regional boundaries
- `data/postcodes.geojson` – postal-code boundaries
- `assets/kortdk-logo-dark.png` – dark-theme logo asset

## Important
Keep the folder names and relative paths unchanged. The JavaScript loads the JSON/GeoJSON files from `data/` using relative URLs. Test the site through a web server/Netlify; opening `index.html` directly as a local file may block `fetch()` requests.

No application features or geographic records were intentionally removed. The large inline data blocks were moved into separate files.
