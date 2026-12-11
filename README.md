# OFFICE TOOLS

Upload the contents of this folder to the root of your GitHub Pages repository. GitHub Pages will open `index.html`, which forwards visitors to `home.html`.

## Pages
- `home.html` — OFFICE TOOLS landing page with the small-t T. monogram.
- `fit-to-platform-generator.html` — FIT TO PLATFORM Image Generator with its own FTP logo and original styling.
- `video-scene-collector.html` — MP4 frame capture plus direct multi-image upload (JPG, PNG, WEBP) and storyboard export.
- `file-compressor-converter.html` — video format conversion and multi-file compression.
- `video-black-frame-remover.html` — black interval detection and removal; audio is retained when present.

## Video processing notes
- Open the website through GitHub Pages (HTTPS) or a local HTTP server. Do not double-click HTML files: browsers give `file://` pages an opaque `null` origin and block the FFmpeg worker.
- FFmpeg WebAssembly and JSZip are loaded from jsDelivr; internet access is required. The FFmpeg module worker is configured explicitly.
- The 3 GB limit is a file-picker ceiling, not a guarantee that a browser can process a 3 GB file. Browser memory limits vary; use server-side FFmpeg for dependable very-large-file jobs.
- Compression estimates a bitrate and reports actual output sizes, but an exact MB target and guaranteed visual quality cannot both be promised.
- Black detection can identify very dark scenes as black; preview the cleaned output before downloading.
