# Vågen configurator

Configurator for IYOZ Vågen, a made-to-order 3D-printed board stand. Live (test) at https://config.iyoz.se.

## Develop

```sh
npm install
npm run dev      # local server with live reload
npm run build    # static site in dist/
npm run preview  # serve dist/
```

Pushing to `main` builds the site and publishes `dist/` to GitHub Pages (`.github/workflows/deploy.yml`).

## Layout

| Path | What |
| --- | --- |
| `src/index.html` | Page markup: preview, controls, share dialog |
| `src/styles.css` | Tailwind v4 plus the page's own styles |
| `src/configurator/geometry.js` | Stand dimensions and the end-profile polygon |
| `src/configurator/render.js` | Draws the 3D preview on a 2D canvas |
| `src/configurator/dimensions.js` | Length / height / width lines on the preview |
| `src/configurator/scad.js`, `stand.scad` | OpenSCAD file for the chosen stand (kept in a hidden field for a future order form) |
| `src/configurator/ori-configurator.js` | `<ori-configurator>` element: controls, state, animation, share link |
| `src/share-dialog.js` | "Share your stand" dialog and the `?name=` label |
| `public/CNAME` | Custom domain, copied into the build |
