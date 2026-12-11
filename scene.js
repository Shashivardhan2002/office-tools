
"use strict";

const $ = id => document.getElementById(id);

let frames = [];
let videoUrl = null;
let currentMode = "manual";
let modeChosen = false;
let autoRunning = false;
let autoCancelled = false;
let storyboardGenerated = false;

const player = $("player");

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

function invalidateStoryboard() {
    storyboardGenerated = false;

    $("storyboard").innerHTML = "";

    $("downloadOriginal").disabled = true;
    $("download684").disabled = true;

    if ($("generateStoryboard")) {
        $("generateStoryboard").disabled = !frames.length;
    }

    if ($("storyStatus")) {
        $("storyStatus").textContent =
            frames.length
                ? "Click Generate Storyboard to create the preview."
                : "";
    }
}

// --------------------------------------------------
// MODE MANAGEMENT
// --------------------------------------------------

function setMode(mode) {
    if (autoRunning) return;

    currentMode = mode;

    $("manualMode").classList.toggle(
        "active",
        modeChosen && mode === "manual"
    );

    $("autoMode").classList.toggle(
        "active",
        modeChosen && mode === "auto"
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
            "Automatic mode selected. Choose how many stills per second to capture."
        );
    }
}

$("manualMode").addEventListener("click", () => {
    modeChosen = true;
    setMode("manual");
});

$("autoMode").addEventListener("click", () => {
    modeChosen = true;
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

    invalidateStoryboard();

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
// CROP BLACK BARS FROM SIDES ONLY
// TOP AND BOTTOM ARE NEVER CROPPED
// --------------------------------------------------

function trimSideBars(canvas) {
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true
    });

    const w = canvas.width;
    const h = canvas.height;

    const data = ctx.getImageData(
        0, 0, w, h
    ).data;

    function columnIsBlack(x) {
        let blackPixels = 0;

        for (let y = 0; y < h; y++) {
            const i = (y * w + x) * 4;

            const luminance =
                0.2126 * data[i] +
                0.7152 * data[i + 1] +
                0.0722 * data[i + 2];

            if (luminance < 16) {
                blackPixels++;
            }
        }

        return blackPixels / h > 0.995;
    }

    let left = 0;
    let right = w - 1;

    // Limit cropping to the outer 20% of each side.
    const limit = Math.floor(w * 0.2);

    while (left < limit && columnIsBlack(left)) {
        left++;
    }

    while (right > w - 1 - limit && columnIsBlack(right)) {
        right--;
    }

    // Keep the original image if cropping is unnecessary
    // or would remove too much of the actual content.
    if (
        left === 0 &&
        right === w - 1
    ) {
        return canvas;
    }

    if (right - left + 1 < w * 0.6) {
        return canvas;
    }

    const output = document.createElement("canvas");

    output.width = right - left + 1;
    output.height = h;

    output.getContext("2d").drawImage(
        canvas,
        left,
        0,
        output.width,
        h,
        0,
        0,
        output.width,
        h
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

    // Crop side bars only. Preserve top and bottom.
    const clean = trimSideBars(canvas);

    return {
        url: clean.toDataURL("image/jpeg", 0.94),
        width: clean.width,
        height: clean.height
    };
}

// --------------------------------------------------
// MANUAL CAPTURE
// --------------------------------------------------

$("capture").addEventListener("click", () => {
    if (currentMode !== "manual") return;

    try {
        const captured = captureCurrentFrame();

        addFrame(
            captured.url,
            captured.width,
            captured.height,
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
// AUTOMATIC STILL GENERATION
// CAPTURES N FRAMES PER SECOND
// --------------------------------------------------

async function generateAutomaticStills() {
    if (
        autoRunning ||
        !player.duration ||
        !player.videoWidth
    ) {
        return;
    }

    const rate = Number($("autoRate").value);

    if (!Number.isFinite(rate) || rate <= 0) {
        setStatus("Please select a valid stills-per-second value.");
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
    $("autoRate").disabled = true;

    const totalDuration = player.duration;
    const interval = 1 / rate;

    let detected = 0;

    try {
        setStatus(
            "Generating " + rate +
            " still(s) per second..."
        );

        for (
            let time = 0;
            time < totalDuration;
            time += interval
        ) {
            if (autoCancelled) break;

            await seekTo(time);

            if (autoCancelled) break;

            const captured = captureCurrentFrame();

            addFrame(
                captured.url,
                captured.width,
                captured.height,
                "auto-scene-" + (frames.length + 1) + ".jpg",
                null,
                false
            );

            detected++;

            // Update the stills display periodically.
            if (detected % 5 === 0) {
                render();
            }

            const progress = Math.min(
                100,
                Math.round(time / totalDuration * 100)
            );

            setStatus(
                "Generating stills... " +
                progress +
                "% · " +
                detected +
                " still(s) captured"
            );
        }

        render();

        if (autoCancelled) {
            setStatus(
                "Generation stopped. " +
                detected +
                " still(s) were saved."
            );
        } else {
            setStatus(
                "Completed. " +
                detected +
                " still(s) captured at " +
                rate +
                " still(s) per second."
            );
        }
    } catch (error) {
        console.error(error);

        render();

        setStatus(
            "Generation error: " + error.message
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
        $("autoRate").disabled = false;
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

    setStatus("Stopping still generation...");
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
        ? `Added ${added} image(s).`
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
// STORYBOARD IS NOT GENERATED HERE
// --------------------------------------------------

function render() {
    $("emptyStills").classList.toggle(
        "hidden",
        frames.length > 0
    );

    $("downloadAll").disabled = !frames.length;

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

    invalidateStoryboard();
}

// --------------------------------------------------
// STORYBOARD COLUMNS
// --------------------------------------------------

function getCols() {
    return $("layout").value === "2x2" ? 2 : 3;
}

// --------------------------------------------------
// STORYBOARD PREVIEW
// ONLY GENERATED WHEN BUTTON IS CLICKED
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

// Generate storyboard only on button click.
$("generateStoryboard").addEventListener("click", () => {
    if (!frames.length) return;

    drawStoryboard();

    storyboardGenerated = true;

    $("downloadOriginal").disabled = false;
    $("download684").disabled = false;

    $("storyStatus").textContent =
        "Storyboard generated successfully.";
});

// Update the preview layout only if it has already been generated.
$("layout").addEventListener("change", () => {
    if (!storyboardGenerated) return;

    drawStoryboard();
});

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
    if (!storyboardGenerated) {
        $("storyStatus").textContent =
            "Generate the storyboard first.";
        return;
    }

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
// DOWNLOAD ALL STILLS AS ZIP
// DOES NOT ADD STORYBOARD
// --------------------------------------------------

$("downloadAll").addEventListener("click", async () => {
    if (!frames.length) return;

    if (!window.JSZip) {
        alert(
            "ZIP library could not load. Check your internet connection."
        );
        return;
    }

    const zip = new JSZip();
    const folder = zip.folder("office-tools-stills");

    $("imageStatus").textContent = "Preparing stills ZIP...";

    try {
        for (let i = 0; i < frames.length; i++) {
            const pngBlob = await frameToPNG(frames[i]);

            folder.file(
                `${String(i + 1).padStart(2, "0")}.png`,
                pngBlob
            );
        }

        const zipBlob = await zip.generateAsync(
            { type: "blob" },
            metadata => {
                $("imageStatus").textContent =
                    "Creating ZIP... " +
                    Math.round(metadata.percent) +
                    "%";
            }
        );

        const url = URL.createObjectURL(zipBlob);

        const link = document.createElement("a");

        link.href = url;
        link.download = "office-tools-stills.zip";
        link.click();

        setTimeout(() => URL.revokeObjectURL(url), 1500);

        $("imageStatus").textContent =
            "All stills downloaded successfully as PNG files.";
    } catch (error) {
        console.error(error);

        $("imageStatus").textContent =
            "Could not create ZIP: " + error.message;
    }
});

// --------------------------------------------------
// INITIAL STATE
// --------------------------------------------------

setMode("manual");
render();
