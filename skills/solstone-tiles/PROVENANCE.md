# provenance and licensing

every file in `solstone-tiles-skill` is licensed under the **MIT License** (Copyright (c) 2026 sol pbc). see the root `LICENSE` file for the full text.

## canonical client shim

- `assets/client/solstone-tile.js` is copied verbatim from `solstone-journal` (`contracts/tiles/client/solstone-tile.js`, SHA-256 `fd01b244fdcd6ab6f326cac0f0777525fecfc9630af14099340fb6857b67455d`, MIT License).
- keep this file unmodified when bundling it at `/lib/solstone-tile.js` inside a tile.

## synthetic William Shakespeare sample pack

- `assets/william-sample/` (`dataset.json` and six metadata-stripped JPEG thumbnails `thumbs/01..06.jpg`, each at most 9,000 raw bytes, stripped of `COM` and `APP1-APP15` segments) and the generated `/demo/{directory,days,indexed,thumbs/*}.js` modules are licensed by sol pbc under the repository **MIT License**.
- the 14-day sample (`2025-10-16` through `2025-10-29`, `Europe/London`) draws on sol pbc's public synthetic diary repository [`solpbc/william_journal`](https://github.com/solpbc/william_journal) at pinned commit `90ffa9fc943eaed643ba31837576ca6e9bcfece5` (the upstream repository keeps its own license separately). the fictional glow lines were written for this kit.
- it is a fictional 1595 diary mapped onto the matching 2025 calendar. it contains zero real personal data, zero living people, zero original audio, zero full-resolution images, and zero credentials. all six sample thumbnails are model-generated and stripped of metadata segments.
