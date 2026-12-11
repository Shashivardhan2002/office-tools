let ffmpegInstance = null;
let ffmpegLoading = null;

async function getFFmpeg(onProgress = () => {}, onLog = () => {}) {

    if (ffmpegInstance) {
        return ffmpegInstance;
    }

    if (!ffmpegLoading) {

        ffmpegLoading = (async () => {

            if (location.protocol === "file:") {
                throw new Error(
                    "Open this page through GitHub Pages or a local HTTP server."
                );
            }

            onLog("Loading FFmpeg engine...");

            // Load FFmpeg library
            const { FFmpeg } = await import(
                "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js"
            );

            // Load FFmpeg utilities
            const { toBlobURL } = await import(
                "https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js"
            );

            const ffmpeg = new FFmpeg();

            // Progress handler
            ffmpeg.on("progress", ({ progress }) => {
                const percentage = Math.max(
                    0,
                    Math.min(100, Math.round(progress * 100))
                );

                onProgress(percentage);
            });

            // Log handler
            ffmpeg.on("log", ({ message }) => {
                onLog(message);
            });

            // FFmpeg core
            const core =
                "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";

            // GitHub Pages same-origin worker
            const worker =
                window.location.origin +
                "/office-tools/ffmpeg-worker/worker.js";

            console.log("FFmpeg worker URL:", worker);

            onLog("Downloading FFmpeg WebAssembly...");

            // Load core files
            const [coreURL, wasmURL] = await Promise.all([

                toBlobURL(
                    core + "/ffmpeg-core.js",
                    "text/javascript"
                ),

                toBlobURL(
                    core + "/ffmpeg-core.wasm",
                    "application/wasm"
                )

            ]);

            onLog("Initializing FFmpeg...");

            // Initialize FFmpeg
            await ffmpeg.load({
                coreURL: coreURL,
                wasmURL: wasmURL,
                classWorkerURL: worker
            });

            ffmpegInstance = ffmpeg;

            onLog("FFmpeg ready!");

            return ffmpeg;

        })().catch(error => {

            console.error("FFmpeg initialization error:", error);

            ffmpegLoading = null;

            throw error;

        });

    }

    return ffmpegLoading;
}


// Safe filename
function safeName(name) {

    return (name || "video")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-z0-9_-]+/gi, "_")
        .slice(0, 70) || "video";

}


// File size formatter
function fmtBytes(bytes) {

    if (bytes < 1024 ** 2) {
        return (bytes / 1024).toFixed(1) + " KB";
    }

    return (bytes / 1024 ** 2).toFixed(1) + " MB";

}
