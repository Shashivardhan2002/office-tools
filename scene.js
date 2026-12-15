"use strict";

const $ = id => document.getElementById(id);

let frames = [];
let videoUrl = null;
let currentMode = "manual";
let modeChosen = true;
let autoRunning = false;
let autoCancelled = false;
let storyboardGenerated = false;
let currentVideoName = null;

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

function getSelectedFrames() {
    return frames.filter(frame => frame.selected);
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
// SELECTION CONTROLS
// --------------------------------------------------

function updateSelectionControls() {
    const selectedCount = getSelectedFrames().length;

    if ($("downloadSelected")) {
        $("downloadSelected").disabled = selectedCount === 0;
    }

    const allSelected =
        frames.length > 0 &&
        selectedCount === frames.length;

    $("selectAllStills").disabled =
        !frames.length || allSelected;

    $("deselectAllStills").disabled =
        !selectedCount;

    $("selectAllStills").classList.toggle(
        "active",
        allSelected
    );

    $("deselectAllStills").classList.toggle(
        "active",
        frames.length > 0 && selectedCount === 0
    );

    $("selectAllStills").setAttribute(
        "aria-pressed",
        String(allSelected)
    );

    $("deselectAllStills").setAttribute(
        "aria-pressed",
        String(frames.length > 0 && selectedCount === 0)
    );

    $("generateStoryboard").disabled =
        selectedCount === 0;

    $("generateStoryboard").textContent =
        selectedCount > 0
            ? `Generate Storyboard (${selectedCount} selected)`
            : "Generate Storyboard";
}

// --------------------------------------------------
// STORYBOARD INVALIDATION
// --------------------------------------------------

function invalidateStoryboard() {
    storyboardGenerated = false;

    $("storyboard").innerHTML = "";

    $("downloadOriginal").disabled = true;
    $("download648").disabled = true;

    updateSelectionControls();

    if ($("storyStatus")) {
        const selectedCount = getSelectedFrames().length;

        $("storyStatus").textContent =
            selectedCount > 0
                ? `${selectedCount} still(s) selected. Click Generate Storyboard when ready.`
                : frames.length
                    ? "Select at least one still to generate a storyboard."
                    : "";
    }
}

// --------------------------------------------------
// MODE MANAGEMENT
// --------------------------------------------------

function setMode(mode) {
    if (autoRunning) return;

    currentMode = mode;

    $("autoRateControl").hidden = mode !== "auto";

    $("manualMode").classList.toggle(
        "active",
        mode === "manual"
    );

    $("autoMode").classList.toggle(
        "active",
        mode === "auto"
    );

    $("manualMode").setAttribute(
        "aria-pressed",
        String(mode === "manual")
    );

    $("autoMode").setAttribute(
        "aria-pressed",
        String(mode === "auto")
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
        $("modeDescription").innerHTML =
            "<strong>Manual Mode:</strong> Play, pause or seek through the video and capture the exact frame you want.";

        setStatus(
            videoReady
                ? "Manual mode selected. Play or seek the video and capture frames."
                : "Manual mode selected. Upload a video to begin capturing frames."
        );
    } else {
        $("modeDescription").innerHTML =
            "<strong>Automatic Mode:</strong> Select the number of stills per second and generate frames throughout the video.";

        setStatus(
            videoReady
                ? "Automatic mode selected. Choose how many stills per second to capture."
                : "Automatic mode selected. Upload a video to begin automatic capture."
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
        blob,
        selected: false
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

    currentVideoName = file.name;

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
    setStatus(
        "Video loaded successfully. Select Manual Mode or Automatic Mode."
    );

    setMode(currentMode);
});

player.addEventListener("canplay", () => {
    setMode(currentMode);
});

// --------------------------------------------------
// REMOVE BLACK SPACE FROM SIDES ONLY
//
// IMPORTANT:
// 1. Black space on the left and right is detected.
// 2. Both sides must contain black bars.
// 3. TOP AND BOTTOM ARE NEVER CROPPED.
// 4. Narrow vertical video content is preserved.
// 5. Actual vertical videos without black bars remain
//    completely unchanged.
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
        let samples = 0;

        const step = Math.max(
            1,
            Math.floor(h / 120)
        );

        for (let y = 0; y < h; y += step) {
            const i = (y * w + x) * 4;

            const luminance =
                0.2126 * data[i] +
                0.7152 * data[i + 1] +
                0.0722 * data[i + 2];

            if (luminance < 24) {
                blackPixels++;
            }

            samples++;
        }

        return samples > 0 &&
            blackPixels / samples >= 0.98;
    }

    let left = 0;
    let right = w - 1;

    const limit = Math.floor(w * 0.45);

    while (
        left < limit &&
        columnIsBlack(left)
    ) {
        left++;
    }

    while (
        right > w - 1 - limit &&
        columnIsBlack(right)
    ) {
        right--;
    }

    const leftBar = left;
    const rightBar = w - 1 - right;

    const minimumBar = Math.max(
        2,
        Math.floor(w * 0.015)
    );

    if (
        leftBar < minimumBar ||
        rightBar < minimumBar
    ) {
        return canvas;
    }

    const newWidth = right - left + 1;

    if (newWidth < w * 0.08) {
        return canvas;
    }

    const output = document.createElement("canvas");

    output.width = newWidth;
    output.height = h;

    output.getContext("2d").drawImage(
        canvas,
        left,
        0,
        newWidth,
        h,
        0,
        0,
        newWidth,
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

    $("autoProgress").hidden = false;
    $("autoProgressBar").style.width = "0%";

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

            if (detected % 5 === 0) {
                render();
            }

            const progress = Math.min(
                100,
                Math.round(time / totalDuration * 100)
            );

            $("autoProgressBar").style.width =
                progress + "%";

            setStatus(
                "Generating stills... " +
                progress +
                "% · " +
                detected +
                " still(s) captured"
            );
        }

        render();

        $("autoProgressBar").style.width = "100%";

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

        $("autoProgress").hidden = true;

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
// Capture the click before any legacy/inline handlers.
// This action does not depend on Select All or on any
// still being selected.
// --------------------------------------------------

document.addEventListener("click", event => {
    const target = event.target;

    const button = target && target.closest
        ? target.closest("#clearScenes")
        : null;

    if (!button) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (autoRunning) {
        $("imageStatus").textContent =
            "Please wait until automatic capture has finished.";
        return;
    }

    revokeFrames();
    frames = [];

    const storyboard = $("storyboard");

    if (storyboard) {
        storyboard.innerHTML = "";
        storyboard.style.display = "";
    }

    storyboardGenerated = false;

    render();

    $("imageStatus").textContent = "All scenes cleared.";

    if ($("storyStatus")) {
        $("storyStatus").textContent =
            "Scenes cleared. Add stills or capture frames to begin again.";
    }
}, true);

// --------------------------------------------------
// SELECT ALL / DESELECT ALL
// --------------------------------------------------

$("selectAllStills").addEventListener("click", () => {
    if (!frames.length) return;

    frames.forEach(frame => {
        frame.selected = true;
    });

    render();

    $("storyStatus").textContent =
        `All ${frames.length} still(s) selected.`;
});

$("deselectAllStills").addEventListener("click", () => {
    frames.forEach(frame => {
        frame.selected = false;
    });

    render();

    $("storyStatus").textContent =
        "All stills deselected. Select the stills you want in your storyboard.";
});

// --------------------------------------------------
// INDIVIDUAL STILL SELECTION
// --------------------------------------------------

function updateSingleSelection(index, checked) {
    if (!frames[index]) return;

    frames[index].selected = checked;

    const item = $("stills").querySelector(
        `[data-frame-index="${index}"]`
    );

    if (item) {
        item.classList.toggle("selected", checked);

        const checkbox = item.querySelector(
            ".still-checkbox"
        );

        if (checkbox) {
            checkbox.checked = checked;
        }
    }

    invalidateStoryboard();
}

// --------------------------------------------------
// STILL DOWNLOAD FILENAME
// Every individual scene is downloaded as sequential PNG.
// --------------------------------------------------

function getStillFilename(frame, index) {
    return `${index + 1}.png`;
}

// --------------------------------------------------
// RENDER INDIVIDUAL STILLS
// --------------------------------------------------

function render() {
    $("emptyStills").classList.toggle(
        "hidden",
        frames.length > 0
    );

    $("downloadAll").disabled = !frames.length;

    if ($("downloadSelected")) {
        $("downloadSelected").disabled =
            getSelectedFrames().length === 0;
    }

    $("clearScenes").disabled =
        !frames.length || autoRunning;

    $("stills").innerHTML = "";

    frames.forEach((frame, index) => {
        const item = document.createElement("div");

        item.className = "still";
        item.dataset.frameIndex = index;

        if (frame.selected) {
            item.classList.add("selected");
        }

        const img = document.createElement("img");

        img.src = frame.url;
        img.alt = "Scene " + (index + 1);

        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.className = "still-checkbox";
        checkbox.checked = !!frame.selected;

        checkbox.setAttribute(
            "aria-label",
            "Select scene " + (index + 1) + " for storyboard"
        );

        checkbox.title =
            "Select this still for the storyboard";

        checkbox.addEventListener("change", () => {
            updateSingleSelection(index, checkbox.checked);
        });

        const link = document.createElement("a");

        link.className = "dl still-download";
        link.href = "#";
        link.download = getStillFilename(frame, index);
        link.title = "Download still as PNG";
        link.setAttribute("aria-label", "Download still as PNG");
        link.textContent = "↓";

        link.addEventListener("click", async event => {
            event.preventDefault();

            if (link.dataset.downloading === "true") return;

            link.dataset.downloading = "true";

            try {
                const pngBlob = await frameToPNG(frame);

                downloadBlob(
                    pngBlob,
                    getStillFilename(frame, index)
                );
            } catch (error) {
                console.error(error);

                setStatus(
                    "Could not download scene: " + error.message
                );
            } finally {
                delete link.dataset.downloading;
            }
        });

        item.append(img, checkbox, link);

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
// CENTRE EVERY INCOMPLETE ROW
// --------------------------------------------------

function drawStoryboard() {
    const host = $("storyboard");

    host.innerHTML = "";

    const selectedFrames = getSelectedFrames();

    if (!selectedFrames.length) {
        return false;
    }

    const cols = getCols();

    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.gap = "0";
    host.style.margin = "0";
    host.style.padding = "0";

    for (
        let i = 0;
        i < selectedFrames.length;
        i += cols
    ) {
        const row = document.createElement("div");

        row.className = "story-row";

        row.style.display = "flex";
        row.style.justifyContent = "center";
        row.style.alignItems = "flex-start";
        row.style.gap = "0";
        row.style.width = "100%";
        row.style.margin = "0";
        row.style.padding = "0";

        const batch = selectedFrames.slice(i, i + cols);

        batch.forEach(frame => {
            const cell = document.createElement("div");

            cell.className = "story-cell";

            cell.style.flex = `0 0 ${100 / cols}%`;
            cell.style.width = `${100 / cols}%`;
            cell.style.maxWidth = `${100 / cols}%`;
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

    return true;
}

// --------------------------------------------------
// GENERATE STORYBOARD BUTTON
// --------------------------------------------------

$("generateStoryboard").addEventListener("click", () => {
    const selectedFrames = getSelectedFrames();

    if (!selectedFrames.length) {
        $("storyStatus").textContent =
            "Please select at least one still before generating the storyboard.";

        return;
    }

    const generated = drawStoryboard();

    if (!generated) {
        $("storyStatus").textContent =
            "No selected stills are available.";

        return;
    }

    storyboardGenerated = true;

    $("downloadOriginal").disabled = false;
    $("download648").disabled = false;

    $("storyStatus").textContent =
        `Storyboard generated successfully using ${selectedFrames.length} selected still(s).`;
});

// --------------------------------------------------
// UPDATE STORYBOARD LAYOUT
// --------------------------------------------------

$("layout").addEventListener("change", () => {
    if (!storyboardGenerated) return;

    const generated = drawStoryboard();

    if (!generated) {
        invalidateStoryboard();
        return;
    }

    $("storyStatus").textContent =
        "Storyboard layout updated.";
});

// --------------------------------------------------
// CREATE STORYBOARD CANVAS
// CENTRE INCOMPLETE ROWS PRECISELY
// --------------------------------------------------

async function makeBoard(width = null) {
    const selectedFrames = getSelectedFrames();

    const imgs = await Promise.all(
        selectedFrames.map(frame => loadImg(frame.url))
    );

    if (!imgs.length) {
        throw new Error("No selected scenes available.");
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
        const offset =
            (cols - row.batch.length) * cellW / 2;

        row.batch.forEach((img, j) => {
            const x = offset + j * cellW;

            ctx.drawImage(
                img,
                x,
                y,
                cellW,
                row.heights[j]
            );
        });

        y += row.h;
    }

    return canvasToBlob(canvas, "image/jpeg", 0.94);
}

// --------------------------------------------------
// DOWNLOAD HELPERS AND STORYBOARD FILENAME
// --------------------------------------------------

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function getStoryboardFilename() {
    return currentVideoName
        ? `${safeName(currentVideoName)}_sb.jpg`
        : "storyboard.jpg";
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

    if (!getSelectedFrames().length) {
        $("storyStatus").textContent =
            "Select at least one still first.";
        return;
    }

    $("storyStatus").textContent =
        "Preparing storyboard...";

    try {
        const blob = await makeBoard(width);

        downloadBlob(blob, name);

        $("storyStatus").textContent =
            "Storyboard downloaded successfully.";
    } catch (error) {
        $("storyStatus").textContent =
            "Could not create storyboard: " + error.message;
    }
}

$("downloadOriginal").addEventListener("click", () => {
    saveBoard(
        null,
        getStoryboardFilename()
    );
});

$("download648").addEventListener("click", () => {
    saveBoard(
        648,
        getStoryboardFilename()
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
// DOWNLOAD STILLS AS PNG ZIP FILES
// Both bulk options use sequential names starting at 1.png.
// Selected scenes are renumbered from 1 in the selected ZIP.
// --------------------------------------------------

async function downloadFramesAsZip(
    framesToDownload,
    zipFilename,
    statusPrefix
) {
    if (!framesToDownload.length) return;

    if (!window.JSZip) {
        alert("ZIP library could not load. Check your internet connection.");
        return;
    }

    const zip = new JSZip();

    $("imageStatus").textContent =
        `Preparing ${statusPrefix} ZIP...`;

    try {
        for (let i = 0; i < framesToDownload.length; i++) {
            const pngBlob = await frameToPNG(framesToDownload[i]);

            zip.file(`${i + 1}.png`, pngBlob);
        }

        const zipBlob = await zip.generateAsync(
            { type: "blob" },
            metadata => {
                $("imageStatus").textContent =
                    `Creating ${statusPrefix} ZIP... ${Math.round(metadata.percent)}%`;
            }
        );

        downloadBlob(zipBlob, zipFilename);

        $("imageStatus").textContent =
            `${statusPrefix} downloaded successfully. PNG files are numbered from 1.`;
    } catch (error) {
        console.error(error);

        $("imageStatus").textContent =
            `Could not create ZIP: ${error.message}`;
    }
}

// --------------------------------------------------
// DOWNLOAD ALL STILLS
// --------------------------------------------------

$("downloadAll").addEventListener("click", async () => {
    await downloadFramesAsZip(
        frames,
        "office-tools-stills.zip",
        "All stills"
    );
});

// --------------------------------------------------
// DOWNLOAD SELECTED STILLS - ZIP ONLY
// Capture at document level so older button/inline handlers
// cannot trigger individual still downloads as well.
// --------------------------------------------------

document.addEventListener("click", async event => {
    const target = event.target;

    const button = target && target.closest
        ? target.closest("#downloadSelected")
        : null;

    if (!button) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (button.disabled) return;

    const selectedFrames = getSelectedFrames();

    if (!selectedFrames.length) {
        $("imageStatus").textContent =
            "Please select at least one still.";

        return;
    }

    await downloadFramesAsZip(
        selectedFrames,
        "selected-stills.zip",
        "Selected stills"
    );
}, true);

// --------------------------------------------------
// INITIAL STATE
// --------------------------------------------------

setMode("manual");
render();
