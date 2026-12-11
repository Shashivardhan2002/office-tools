
"use strict";

const $ = id => document.getElementById(id);

let frames = [];
let videoUrl = null;
let currentMode = "manual";
let autoRunning = false;
let autoCancelled = false;

const player = $("player");

// More sensitive automatic detection
const AUTO_SAMPLE_INTERVAL = 0.2;
const SCENE_THRESHOLD = 0.015;
const MIN_SCENE_GAP = 0.2;

// --------------------------------------------------
// UTILITIES
// --------------------------------------------------

function safeName(n) {
    return (n || "scene")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-z0-9_-]+/gi, "_")
        .slice(0, 70) || "scene";
}

function clock(s) {
    if (!isFinite(s)) return "00:00";

    return String(Math.floor(s / 60)).padStart(2, "0") +
        ":" +
        String(Math.floor(s % 60)).padStart(2, "0");
}

function loadImg(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();

        img.onload = () => resolve(img);
        img.onerror = () => reject(
            new Error("Could not load image.")
        );

        img.src = src;
    });
}

function canvasToBlob(canvas, type = "image/png", quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) resolve(blob);
            else reject(new Error("Image conversion failed."));
        }, type, quality);
    });
}

function setStatus(message) {
    $("sceneStatus").textContent = message;
}

function revokeFrames() {
    frames.forEach(frame => {
        if (
            frame.url &&
            frame.url.startsWith("blob:")
        ) {
            URL.revokeObjectURL(frame.url);
        }
    });
}

// --------------------------------------------------
// MODE MANAGEMENT
// --------------------------------------------------

function setMode(mode) {
    if (autoRunning) return;

    currentMode = mode;

    $("manualMode").classList.toggle(
        "active",
        mode === "manual"
    );

    $("autoMode").classList.toggle(
        "active",
        mode === "auto"
    );

    const videoReady =
        player.readyState >= 2 &&
        player.videoWidth > 0;

    $("capture").disabled =
        !videoReady || mode !== "manual";

    $("generateAuto").disabled =
        !videoReady || mode !== "auto";

    $("stopAuto").disabled = true;

    if (mode === "manual") {
        setStatus(
            "Manual mode selected. Play or seek the video and capture frames."
        );
    } else {
        setStatus(
            "Automatic mode selected. Generate stills from detected scene changes."
        );
    }
}

$("manualMode").addEventListener("click", () => {
    setMode("manual");
});

$("autoMode").addEventListener("click", () => {
    setMode("auto");
});

// --------------------------------------------------
// ADD FRAME
// --------------------------------------------------

function addFrame(
    url,
    w,
    h,
    sourceName = "scene",
    blob = null,
    refresh = true
) {
    frames.push({
        url,
        w,
        h,
        sourceName,
        blob
    });

    if (refresh) render();
}

// --------------------------------------------------
// VIDEO UPLOAD
// --------------------------------------------------

$("videoFile").addEventListener("change", e => {
    const file = e.target.files[0];

    if (!file) return;

    const validExtension = /\.(mp4|mov)$/i.test(file.name);

    const validType = [
        "video/mp4",
        "video/quicktime"
    ].includes(file.type);

    if (!validExtension && !validType) {
        alert("Please choose an MP4 or MOV video.");
        e.target.value = "";
        return;
    }

    if (autoRunning) {
        autoCancelled = true;
    }

    if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
    }

    revokeFrames();
    frames = [];
    render();

    player.pause();
    player.removeAttribute("src");
    player.load();

    videoUrl = URL.createObjectURL(file);

    player.src = videoUrl;
    player.load();

    $("fileInfo").textContent =
        file.name + " · " +
        (file.size / 1048576).toFixed(1) +
        " MB";

    $("capture").disabled = true;
    $("generateAuto").disabled = true;

    setStatus("Loading video...");

    player.onerror = () => {
        $("capture").disabled = true;
        $("generateAuto").disabled = true;

        setStatus(
            "This video format could not be decoded by your browser. Try converting it to MP4 (H.264)."
        );
    };
});

// --------------------------------------------------
// VIDEO READY
// --------------------------------------------------

player.addEventListener("loadedmetadata", () => {
    $("seek").value = 0;

    $("timeLabel").textContent =
        clock(0) + " / " + clock(player.duration);

    setStatus(
        "Video loaded successfully. Select Manual Mode or Automatic Mode."
    );

    setMode(currentMode);
});

player.addEventListener("canplay", () => {
    setMode(currentMode);
});

player.addEventListener("timeupdate", () => {
    if (player.duration) {
        $("seek").value =
            Math.round(
                player.currentTime / player.duration * 1000
            );

        $("timeLabel").textContent =
            clock(player.currentTime) +
            " / " +
            clock(player.duration);
    }
});

$("seek").addEventListener("input", () => {
    if (player.duration) {
        player.currentTime =
            Number($("seek").value) / 1000 *
            player.duration;
    }
});

// --------------------------------------------------
// REMOVE LETTERBOX BARS
// --------------------------------------------------

function trimLetterbox(canvas) {
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true
    });

    const w = canvas.width;
    const h = canvas.height;

    const data = ctx.getImageData(
        0, 0, w, h
    ).data;

    const rowBlack = y => {
        let count = 0;

        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;

            const luminance =
                0.2126 * data[i] +
                0.7152 * data[i + 1] +
                0.0722 * data[i + 2];

            if (luminance < 16) count++;
        }

        return count / w > 0.995;
    };

    let top = 0;
    let bottom = h - 1;

    const limit = Math.floor(h * 0.2);

    while (top < limit && rowBlack(top)) {
        top++;
    }

    while (bottom > h - limit && rowBlack(bottom)) {
        bottom--;
    }

    if (
        (top === 0 && bottom === h - 1) ||
        bottom - top < h * 0.6
    ) {
        return canvas;
    }

    const output = document.createElement("canvas");

    output.width = w;
    output.height = bottom - top + 1;

    output.getContext("2d").drawImage(
        canvas,
        0, top, w, output.height,
        0, 0, w, output.height
    );

    return output;
}

// --------------------------------------------------
// CAPTURE CURRENT VIDEO FRAME
// --------------------------------------------------

function captureCurrentFrame() {
    if (
        !player.videoWidth ||
        player.readyState < 2
    ) {
        throw new Error("Video frame is not ready.");
    }

    const canvas = document.createElement("canvas");

    canvas.width = player.videoWidth;
    canvas.height = player.videoHeight;

    canvas.getContext("2d").drawImage(
        player,
        0,
        0,
        canvas.width,
        canvas.height
    );

    const clean = trimLetterbox(canvas);

    return clean.toDataURL("image/jpeg", 0.94);
}

// --------------------------------------------------
// MANUAL CAPTURE
// --------------------------------------------------

$("capture").addEventListener("click", () => {
    if (currentMode !== "manual") return;

    try {
        const url = captureCurrentFrame();

        addFrame(
            url,
            player.videoWidth,
            player.videoHeight,
            "video-scene-" + (frames.length + 1) + ".jpg"
        );

        setStatus(
            "Captured scene " +
            frames.length +
            " at " +
            clock(player.currentTime)
        );
    } catch (error) {
        setStatus(error.message);
    }
});

// --------------------------------------------------
// AUTOMATIC SCENE DETECTION
// --------------------------------------------------

const signatureCanvas = document.createElement("canvas");

signatureCanvas.width = 64;
signatureCanvas.height = 36;

const signatureContext = signatureCanvas.getContext("2d", {
    willReadFrequently: true
});

function getFrameSignature() {
    signatureContext.drawImage(
        player,
        0,
        0,
        signatureCanvas.width,
        signatureCanvas.height
    );

    const pixels = signatureContext.getImageData(
        0,
        0,
        signatureCanvas.width,
        signatureCanvas.height
    ).data;

    const signature = new Uint8Array(
        signatureCanvas.width * signatureCanvas.height
    );

    for (let i = 0, p = 0; i < pixels.length; i += 4) {
        signature[p++] = Math.round(
            0.299 * pixels[i] +
            0.587 * pixels[i + 1] +
            0.114 * pixels[i + 2]
        );
    }

    return signature;
}

function compareFrames(previous, current) {
    if (!previous || !current) return 1;

    let difference = 0;

    for (let i = 0; i < previous.length; i++) {
        difference += Math.abs(
            previous[i] - current[i]
        );
    }

    return difference / (previous.length * 255);
}

// --------------------------------------------------
// WAIT FOR VIDEO SEEK
// --------------------------------------------------

function seekTo(time) {
    return new Promise((resolve, reject) => {
        if (Math.abs(player.currentTime - time) < 0.001) {
            resolve();
            return;
        }

        let finished = false;

        const cleanup = () => {
            player.removeEventListener("seeked", onSeeked);
            player.removeEventListener("error", onError);
            clearTimeout(timer);
        };

        const finish = (error = null) => {
            if (finished) return;

            finished = true;
            cleanup();

            if (error) reject(error);
            else resolve();
        };

        const onSeeked = () => finish();

        const onError = () => {
            finish(new Error("Video seeking failed."));
        };

        const timer = setTimeout(() => {
            finish(new Error("Video seeking timed out."));
        }, 10000);

        player.addEventListener("seeked", onSeeked, {
            once: true
        });

        player.addEventListener("error", onError, {
            once: true
        });

        player.currentTime = time;
    });
}

// --------------------------------------------------
// AUTOMATIC GENERATION
// --------------------------------------------------

async function generateAutomaticStills() {
    if (
        autoRunning ||
        !player.duration ||
        !player.videoWidth
    ) {
        return;
    }

    autoRunning = true;
    autoCancelled = false;

    const wasPlaying = !player.paused;
    const originalTime = player.currentTime;

    player.pause();

    $("manualMode").disabled = true;
    $("autoMode").disabled = true;
    $("capture").disabled = true;
    $("generateAuto").disabled = true;
    $("stopAuto").disabled = false;

    let lastCapturedSignature = null;
    let lastCapturedTime = -Infinity;
    let detected = 0;

    const totalDuration = player.duration;

    try {
        setStatus("Starting sensitive scene detection...");

        for (
            let time = 0;
            time < totalDuration;
            time += AUTO_SAMPLE_INTERVAL
        ) {
            if (autoCancelled) break;

            await seekTo(time);

            if (autoCancelled) break;

            const signature = getFrameSignature();

            // Compare with the LAST CAPTURED frame.
            // This also detects gradual visual changes.
            const difference = lastCapturedSignature
                ? compareFrames(
                    lastCapturedSignature,
                    signature
                )
                : 1;

            const isFirstFrame =
                lastCapturedSignature === null;

            const enoughTimePassed =
                time - lastCapturedTime >= MIN_SCENE_GAP;

            const isVisualChange =
                difference >= SCENE_THRESHOLD;

            if (
                isFirstFrame ||
                (enoughTimePassed && isVisualChange)
            ) {
                const url = captureCurrentFrame();

                addFrame(
                    url,
                    player.videoWidth,
                    player.videoHeight,
                    "auto-scene-" + (frames.length + 1) + ".jpg",
                    null,
                    false
                );

                lastCapturedSignature = signature;
                lastCapturedTime = time;
                detected++;

                // Refresh the stills display periodically
                // instead of rebuilding it for every frame.
                if (detected % 5 === 0) {
                    render();
                }
            }

            const progress = Math.min(
                100,
                Math.round(time / totalDuration * 100)
            );

            setStatus(
                "Detecting scene changes... " +
                progress +
                "% · " +
                detected +
                " still(s) found"
            );
        }

        // Include the final video frame if it is different
        // from the last captured frame.
        if (!autoCancelled && totalDuration > 0) {
            const finalTime = Math.max(
                0,
                totalDuration - 0.05
            );

            await seekTo(finalTime);

            if (!autoCancelled) {
                const finalSignature = getFrameSignature();

                const finalDifference = lastCapturedSignature
                    ? compareFrames(
                        lastCapturedSignature,
                        finalSignature
                    )
                    : 1;

                if (
                    !lastCapturedSignature ||
                    (
                        finalDifference >= SCENE_THRESHOLD &&
                        finalTime - lastCapturedTime >= MIN_SCENE_GAP
                    )
                ) {
                    const url = captureCurrentFrame();

                    addFrame(
                        url,
                        player.videoWidth,
                        player.videoHeight,
                        "auto-scene-" + (frames.length + 1) + ".jpg",
                        null,
                        false
                    );

                    detected++;
                }
            }
        }

        render();

        if (autoCancelled) {
            setStatus(
                "Automatic generation stopped. " +
                detected +
                " still(s) were saved."
            );
        } else {
            setStatus(
                "Automatic generation completed. " +
                detected +
                " still(s) detected."
            );
        }
    } catch (error) {
        console.error(error);

        render();

        setStatus(
            "Scene detection error: " + error.message
        );
    } finally {
        try {
            await seekTo(
                Math.min(originalTime, totalDuration)
            );
        } catch (error) {
            console.warn(
                "Could not restore video position.",
                error
            );
        }

        autoRunning = false;

        $("manualMode").disabled = false;
        $("autoMode").disabled = false;
        $("stopAuto").disabled = true;

        setMode(currentMode);

        if (wasPlaying && !autoCancelled) {
            player.play().catch(() => {});
        }
    }
}

// --------------------------------------------------
// AUTOMATIC MODE BUTTONS
// --------------------------------------------------

$("generateAuto").addEventListener(
    "click",
    generateAutomaticStills
);

$("stopAuto").addEventListener("click", () => {
    if (!autoRunning) return;

    autoCancelled = true;
    $("stopAuto").disabled = true;

    setStatus("Stopping scene detection...");
});

// --------------------------------------------------
// ADD IMAGE FILES
// --------------------------------------------------

$("sceneImages").addEventListener("change", async e => {
    const files = Array.from(e.target.files || []);

    let added = 0;

    for (const file of files) {
        if (
            !/^image\/(jpeg|png|webp)$/.test(file.type)
        ) {
            continue;
        }

        try {
            const url = URL.createObjectURL(file);
            const img = await loadImg(url);

            addFrame(
                url,
                img.naturalWidth,
                img.naturalHeight,
                file.name,
                file
            );

            added++;
        } catch (error) {
            console.warn(
                "Could not load image:",
                file.name,
                error
            );
        }
    }

    $("imageStatus").textContent = added
        ? `Added ${added} image(s) to the storyboard.`
        : "No supported images were added.";

    e.target.value = "";
});

// --------------------------------------------------
// CLEAR ALL SCENES
// --------------------------------------------------

$("clearScenes").addEventListener("click", () => {
    if (autoRunning) return;

    revokeFrames();

    frames = [];

    render();

    $("imageStatus").textContent = "All scenes cleared.";
});

// --------------------------------------------------
// RENDER INDIVIDUAL STILLS
// --------------------------------------------------

function render() {
    $("emptyStills").classList.toggle(
        "hidden",
        frames.length > 0
    );

    $("downloadAll").disabled =
        $("downloadOriginal").disabled =
        $("download684").disabled =
        !frames.length;

    $("clearScenes").disabled =
        !frames.length || autoRunning;

    $("stills").innerHTML = "";

    frames.forEach((frame, index) => {
        const item = document.createElement("div");

        item.className = "still";

        const img = document.createElement("img");

        img.src = frame.url;
        img.alt = "Scene " + (index + 1);

        const link = document.createElement("a");

        link.className = "dl";
        link.href = frame.url;

        link.download =
            "office-tools-scene-" +
            String(index + 1).padStart(2, "0") +
            ".jpg";

        link.title = "Download scene";
        link.textContent = "↓";

        item.append(img, link);

        $("stills").appendChild(item);
    });

    drawStoryboard();
}

// --------------------------------------------------
// STORYBOARD COLUMNS
// --------------------------------------------------

function getCols() {
    return $("layout").value === "2x2" ? 2 : 3;
}

// --------------------------------------------------
// STORYBOARD PREVIEW
// --------------------------------------------------

function drawStoryboard() {
    const host = $("storyboard");

    host.innerHTML = "";

    if (!frames.length) return;

    const cols = getCols();

    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.gap = "0";
    host.style.margin = "0";
    host.style.padding = "0";

    for (let i = 0; i < frames.length; i += cols) {
        const row = document.createElement("div");

        row.className = "story-row";

        row.style.display = "grid";
        row.style.gridTemplateColumns =
            `repeat(${cols}, minmax(0, 1fr))`;

        row.style.gap = "0";
        row.style.width = "100%";
        row.style.margin = "0";
        row.style.padding = "0";

        const batch = frames.slice(i, i + cols);

        const offset = batch.length < cols
            ? Math.floor((cols - batch.length) / 2)
            : 0;

        batch.forEach((frame, j) => {
            const cell = document.createElement("div");

            cell.className = "story-cell";

            cell.style.gridColumn =
                String(offset + j + 1);

            cell.style.width = "100%";
            cell.style.minWidth = "0";
            cell.style.margin = "0";
            cell.style.padding = "0";
            cell.style.border = "0";
            cell.style.lineHeight = "0";

            const img = document.createElement("img");

            img.src = frame.url;
            img.alt = "Storyboard scene";

            img.style.display = "block";
            img.style.width = "100%";
            img.style.height = "auto";
            img.style.objectFit = "contain";
            img.style.margin = "0";
            img.style.padding = "0";
            img.style.border = "0";

            cell.appendChild(img);
            row.appendChild(cell);
        });

        host.appendChild(row);
    }
}

$("layout").addEventListener(
    "change",
    drawStoryboard
);

// --------------------------------------------------
// CREATE STORYBOARD CANVAS
// --------------------------------------------------

async function makeBoard(width = null) {
    const imgs = await Promise.all(
        frames.map(frame => loadImg(frame.url))
    );

    if (!imgs.length) {
        throw new Error("No scenes available.");
    }

    const cols = getCols();

    const cellW = width
        ? width / cols
        : Math.max(...imgs.map(img => img.naturalWidth));

    const rows = [];

    for (let i = 0; i < imgs.length; i += cols) {
        const batch = imgs.slice(i, i + cols);

        const heights = batch.map(img =>
            cellW * img.naturalHeight / img.naturalWidth
        );

        rows.push({
            batch,
            heights,
            h: Math.max(...heights)
        });
    }

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(cellW * cols);

    canvas.height = Math.max(
        1,
        Math.ceil(
            rows.reduce((sum, row) => sum + row.h, 0)
        )
    );

    const ctx = canvas.getContext("2d");

    let y = 0;

    for (const row of rows) {
        const offset = row.batch.length < cols
            ? Math.floor((cols - row.batch.length) / 2)
            : 0;

        row.batch.forEach((img, j) => {
            ctx.drawImage(
                img,
                (offset + j) * cellW,
                y,
                cellW,
                row.heights[j]
            );
        });

        y += row.h;
    }

    return canvasToBlob(canvas);
}

// --------------------------------------------------
// DOWNLOAD STORYBOARD
// --------------------------------------------------

async function saveBoard(width, name) {
    $("storyStatus").textContent =
        "Preparing storyboard...";

    try {
        const blob = await makeBoard(width);

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;
        link.download = name;
        link.click();

        setTimeout(() => URL.revokeObjectURL(url), 1500);

        $("storyStatus").textContent =
            "Storyboard downloaded.";
    } catch (error) {
        $("storyStatus").textContent =
            "Could not create storyboard: " + error.message;
    }
}

$("downloadOriginal").addEventListener("click", () => {
    saveBoard(
        null,
        "office-tools-storyboard-original.png"
    );
});

$("download684").addEventListener("click", () => {
    saveBoard(
        684,
        "office-tools-storyboard-684px.png"
    );
});

// --------------------------------------------------
// CONVERT EACH STILL TO PNG
// --------------------------------------------------

async function frameToPNG(frame) {
    const img = await loadImg(frame.url);

    const canvas = document.createElement("canvas");

    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;

    canvas.getContext("2d").drawImage(img, 0, 0);

    return canvasToBlob(canvas, "image/png");
}

// --------------------------------------------------
// DOWNLOAD ALL SCENES AS ZIP
// --------------------------------------------------

$("downloadAll").addEventListener("click", async () => {
    if (!window.JSZip) {
        alert(
            "ZIP library could not load. Check your internet connection."
        );
        return;
    }

    const zip = new JSZip();
    const folder = zip.folder("office-tools");

    $("storyStatus").textContent = "Preparing ZIP...";

    try {
        for (let i = 0; i < frames.length; i++) {
            const pngBlob = await frameToPNG(frames[i]);

            folder.file(
                `${String(i + 1).padStart(2, "0")}.png`,
                pngBlob
            );
        }

        const storyboardBlob = await makeBoard();

        folder.file(
            "storyboard.png",
            storyboardBlob
        );

        const zipBlob = await zip.generateAsync(
            { type: "blob" },
            metadata => {
                $("storyStatus").textContent =
                    "Creating ZIP... " +
                    Math.round(metadata.percent) +
                    "%";
            }
        );

        const url = URL.createObjectURL(zipBlob);

        const link = document.createElement("a");

        link.href = url;
        link.download = "office-tools-scenes.zip";
        link.click();

        setTimeout(() => URL.revokeObjectURL(url), 1500);

        $("storyStatus").textContent =
            "ZIP downloaded successfully with numbered PNG scenes.";
    } catch (error) {
        console.error(error);

        $("storyStatus").textContent =
            "Could not create ZIP: " + error.message;
    }
});

// --------------------------------------------------
// INITIAL STATE
// --------------------------------------------------

setMode("manual");
render();
