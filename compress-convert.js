
"use strict";

const el = id => document.getElementById(id);

const MAX_SIZE = 3 * 1024 ** 3;
const MAX_FILES = 15;

let convertFile = null;
let selectedFiles = [];
let compressedFiles = [];

let compressionRunning = false;
let compressionCancelled = false;

let convertRunning = false;
let convertCancelled = false;

let compressionUI = [];
let convertDownloadUrl = null;

let activeCompressionIndex = -1;


// ==========================================
// COMMON FUNCTIONS
// ==========================================

function formatBytes(bytes) {
    if (bytes < 1024 ** 2) {
        return (bytes / 1024).toFixed(1) + " KB";
    }

    return (bytes / 1024 ** 2).toFixed(2) + " MB";
}

function safeFilename(name) {
    return (name || "video")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-z0-9_-]+/gi, "_")
        .slice(0, 70) || "video";
}

function getExtension(name) {
    return (name.split(".").pop() || "mp4")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "") || "mp4";
}

function setProgress(type, percentage, message) {
    const value = Math.max(0, Math.min(100, percentage));

    el(type + "Progress").style.width = value + "%";
    el(type + "ProgressPercent").textContent =
        Math.round(value) + "%";

    el(type + "ProgressText").textContent = message;
}

function getDuration(file) {
    return new Promise(resolve => {
        const url = URL.createObjectURL(file);

        // Used only to read metadata.
        // This element is never added to the page or displayed.
        const metadataReader = document.createElement("video");

        metadataReader.preload = "metadata";
        metadataReader.muted = true;
        metadataReader.controls = false;

        const cleanup = () => {
            URL.revokeObjectURL(url);
            metadataReader.removeAttribute("src");
            metadataReader.load();
        };

        metadataReader.onloadedmetadata = () => {
            const duration = metadataReader.duration;
            cleanup();

            resolve(
                Number.isFinite(duration) && duration > 0
                    ? duration
                    : 60
            );
        };

        metadataReader.onerror = () => {
            cleanup();
            resolve(60);
        };

        metadataReader.src = url;
    });
}

function getMode() {
    return document.querySelector(
        'input[name="compressionMode"]:checked'
    ).value;
}

function clearOldDownloads() {
    el("downloadArea").classList.add("hidden");
    el("downloadSingle").classList.add("hidden");
    el("downloadCompressed").classList.add("hidden");
}

function setItemProgress(ui, percentage, message) {
    const value = Math.max(0, Math.min(100, percentage));

    ui.progressBar.classList.remove("indeterminate");
    ui.progressBar.style.width = value + "%";

    ui.percent.textContent = Math.round(value) + "%";
    ui.progressText.textContent = message;
}

function setItemLoading(ui, message) {
    ui.progressBar.style.width = "35%";
    ui.progressBar.classList.add("indeterminate");

    ui.percent.textContent = "…";
    ui.progressText.textContent = message;
}

function revokeConvertDownload() {
    if (convertDownloadUrl) {
        URL.revokeObjectURL(convertDownloadUrl);
        convertDownloadUrl = null;
    }
}


// ==========================================
// FFMPEG PROGRESS LISTENER
// ==========================================

function attachFFmpegProgress(ffmpeg, callback) {
    const handler = event => {
        if (!event || !Number.isFinite(event.progress)) return;

        const percentage = Math.max(
            0,
            Math.min(100, event.progress * 100)
        );

        callback(percentage);
    };

    ffmpeg.on("progress", handler);

    return () => {
        try {
            ffmpeg.off("progress", handler);
        } catch (_) {}
    };
}


// ==========================================
// CONVERTER FILE SELECTION
// ==========================================

el("convertFile").addEventListener("change", event => {
    if (convertRunning) return;

    convertFile = event.target.files[0] || null;

    revokeConvertDownload();

    el("convertDownload").removeAttribute("href");
    el("convertDownload").classList.add("hidden");
    el("convertTask").classList.add("hidden");

    if (!convertFile) {
        el("convertInfo").textContent = "No video selected.";
        el("convertBtn").disabled = true;
        return;
    }

    if (convertFile.size > MAX_SIZE) {
        alert("Video exceeds the maximum 3 GB limit.");

        convertFile = null;
        event.target.value = "";

        el("convertInfo").textContent = "No video selected.";
        el("convertBtn").disabled = true;
        return;
    }

    el("convertInfo").textContent =
        convertFile.name + " · " + formatBytes(convertFile.size);

    el("convertItemName").textContent = convertFile.name;
    el("convertItemSize").textContent =
        "Original size: " + formatBytes(convertFile.size);

    el("convertTask").classList.remove("hidden");

    el("convertItemStatus").textContent = "Ready to convert.";
    el("convertItemProgress").classList.remove("indeterminate");
    el("convertItemProgress").style.width = "0%";
    el("convertItemProgressText").textContent = "Ready";
    el("convertItemPercent").textContent = "0%";

    el("convertBtn").disabled = false;
    el("convertStatus").textContent = "";

    setProgress("convert", 0, "Ready");
});


// ==========================================
// CONVERTER CANCELLATION
// ==========================================

el("cancelConvertBtn").addEventListener("click", () => {
    if (!convertRunning || convertCancelled) return;

    convertCancelled = true;

    el("cancelConvertBtn").disabled = true;
    el("cancelConvertBtn").textContent = "Cancelling...";

    el("convertItemStatus").textContent =
        "Cancellation requested. Waiting for the current operation to finish...";

    el("convertStatus").textContent = "Cancelling conversion...";
});


// ==========================================
// VIDEO CONVERTER
// ==========================================

el("convertBtn").addEventListener("click", async () => {
    if (!convertFile || convertRunning) return;

    const file = convertFile;
    const button = el("convertBtn");

    convertRunning = true;
    convertCancelled = false;

    button.disabled = true;

    revokeConvertDownload();

    el("convertDownload").removeAttribute("href");
    el("convertDownload").classList.add("hidden");

    el("cancelConvertBtn").classList.remove("hidden");
    el("cancelConvertBtn").disabled = false;
    el("cancelConvertBtn").textContent = "Cancel Conversion";

    el("convertFormat").disabled = true;
    el("convertFile").disabled = true;

    el("convertTask").classList.remove("hidden");

    el("convertItemStatus").textContent = "Loading video engine...";
    el("convertItemProgress").classList.remove("indeterminate");
    el("convertItemProgress").style.width = "0%";
    el("convertItemProgressText").textContent = "Initializing";
    el("convertItemPercent").textContent = "0%";

    setProgress("convert", 0, "Initializing");

    let ffmpeg;
    let input;
    let output;
    let removeProgressListener = null;

    try {
        ffmpeg = await getFFmpeg(
            () => {},
            message => console.log("FFmpeg:", message)
        );

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        removeProgressListener = attachFFmpegProgress(
            ffmpeg,
            percentage => {
                if (convertCancelled) return;

                el("convertItemProgress").classList.remove("indeterminate");
                el("convertItemProgress").style.width = percentage + "%";

                el("convertItemPercent").textContent =
                    Math.round(percentage) + "%";

                el("convertItemProgressText").textContent =
                    "Converting video";

                setProgress("convert", percentage, "Converting video");
            }
        );

        const extension = getExtension(file.name);
        input = "convert_input." + extension;

        const format = el("convertFormat").value;
        output = "converted_video." + format;

        el("convertItemStatus").textContent =
            "Preparing " + file.name + "...";

        const inputData = new Uint8Array(
            await file.arrayBuffer()
        );

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        await ffmpeg.writeFile(input, inputData);

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        const args = [
            "-i", input,
            "-map", "0:v:0?",
            "-map", "0:a:0?"
        ];

        if (format === "mp4" || format === "mov") {
            args.push(
                "-c:v", "libx264",
                "-preset", "ultrafast",
                "-crf", "23",
                "-threads", "0",
                "-c:a", "aac",
                "-movflags", "+faststart"
            );
        } else {
            args.push(
                "-c:v", "libvpx-vp9",
                "-crf", "34",
                "-b:v", "0",
                "-deadline", "realtime",
                "-cpu-used", "8",
                "-row-mt", "1",
                "-c:a", "libopus"
            );
        }

        args.push(output);

        el("convertItemStatus").textContent =
            "Converting video. Please wait...";

        setItemLoading(
            {
                progressBar: el("convertItemProgress"),
                percent: el("convertItemPercent"),
                progressText: el("convertItemProgressText")
            },
            "Converting"
        );

        await ffmpeg.exec(args);

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        const data = await ffmpeg.readFile(output);

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        const mime =
            format === "webm"
                ? "video/webm"
                : format === "mov"
                    ? "video/quicktime"
                    : "video/mp4";

        const blob = new Blob([data], { type: mime });

        convertDownloadUrl = URL.createObjectURL(blob);

        const download = el("convertDownload");

        download.href = convertDownloadUrl;
        download.download = safeFilename(file.name) + "." + format;
        download.classList.remove("hidden");

        el("convertItemStatus").textContent =
            "✓ Conversion successful. Final size: " +
            formatBytes(blob.size);

        el("convertItemProgress").classList.remove("indeterminate");
        el("convertItemProgress").style.width = "100%";
        el("convertItemProgressText").textContent = "Completed";
        el("convertItemPercent").textContent = "100%";

        setProgress("convert", 100, "Completed");

        el("convertStatus").textContent = "Conversion successful!";

    } catch (error) {
        console.error(error);

        if (
            error.message === "CONVERSION_CANCELLED" ||
            convertCancelled
        ) {
            el("convertItemStatus").textContent =
                "Conversion cancelled. No download was created.";

            el("convertItemProgress").classList.remove("indeterminate");
            el("convertItemProgress").style.width = "0%";
            el("convertItemProgressText").textContent = "Cancelled";
            el("convertItemPercent").textContent = "0%";

            setProgress("convert", 0, "Cancelled");
            el("convertStatus").textContent = "Conversion cancelled.";

        } else {
            el("convertItemStatus").textContent =
                "Conversion failed: " + error.message;

            el("convertItemProgress").classList.remove("indeterminate");
            el("convertItemProgress").style.width = "0%";
            el("convertItemProgressText").textContent = "Failed";
            el("convertItemPercent").textContent = "0%";

            setProgress("convert", 0, "Failed");

            el("convertStatus").textContent =
                "Conversion failed: " + error.message;
        }

    } finally {
        if (removeProgressListener) {
            removeProgressListener();
        }

        if (ffmpeg) {
            if (input) {
                try {
                    await ffmpeg.deleteFile(input);
                } catch (_) {}
            }

            if (output) {
                try {
                    await ffmpeg.deleteFile(output);
                } catch (_) {}
            }
        }

        convertRunning = false;

        button.disabled = !convertFile;
        el("convertFormat").disabled = false;
        el("convertFile").disabled = false;

        el("cancelConvertBtn").classList.add("hidden");
        el("cancelConvertBtn").disabled = false;
        el("cancelConvertBtn").textContent = "Cancel Conversion";
    }
});


// ==========================================
// COMPRESSION MODE
// ==========================================

document.querySelectorAll(
    'input[name="compressionMode"]'
).forEach(radio => {
    radio.addEventListener("change", () => {
        const individual = getMode() === "individual";

        el("individualTargets").classList.toggle(
            "hidden",
            !individual
        );

        el("combinedTargets").classList.toggle(
            "hidden",
            individual
        );
    });
});


// ==========================================
// CREATE TEXT-ONLY VIDEO PREVIEW CARDS
// No player, no thumbnail, no playback
// ==========================================

function createCompressionPreview(file, index) {
    const card = document.createElement("div");
    card.className = "preview-card";

    const title = document.createElement("strong");
    title.className = "preview-file-name";
    title.textContent = (index + 1) + ". " + file.name;

    const size = document.createElement("div");
    size.className = "preview-file-size";
    size.textContent = "Original size: " + formatBytes(file.size);

    const progressWrapper = document.createElement("div");
    progressWrapper.className = "preview-progress";

    const progressBar = document.createElement("span");
    progressWrapper.appendChild(progressBar);

    const progressLabel = document.createElement("div");
    progressLabel.className = "progress-label";

    const progressText = document.createElement("span");
    progressText.textContent = "Waiting";

    const percent = document.createElement("span");
    percent.textContent = "0%";

    progressLabel.append(progressText, percent);

    const status = document.createElement("p");
    status.className = "preview-status";
    status.textContent = "Waiting for compression.";

    const actions = document.createElement("div");
    actions.className = "preview-actions";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "secondary cancel-one-btn";
    cancel.textContent = "Cancel";
    cancel.classList.add("hidden");

    const download = document.createElement("button");
    download.type = "button";
    download.textContent = "Download";
    download.classList.add("hidden");

    actions.append(cancel, download);

    const details = document.createElement("div");
    details.className = "result-details hidden";

    card.append(
        title,
        size,
        progressWrapper,
        progressLabel,
        status,
        details,
        actions
    );

    const ui = {
        card,
        progressBar,
        progressText,
        percent,
        status,
        cancel,
        download,
        details,
        cancelled: false,
        completed: false,
        processing: false,
        result: null,
        file,
        index
    };

    cancel.addEventListener("click", () => {
        if (
            ui.completed ||
            ui.cancelled ||
            !compressionRunning
        ) {
            return;
        }

        ui.cancelled = true;

        cancel.disabled = true;
        cancel.textContent = "Cancelling...";

        if (activeCompressionIndex === index) {
            status.textContent =
                "Cancellation requested. Waiting for this video to finish its current processing step...";
        } else {
            status.textContent =
                "This video has been cancelled and will be skipped.";

            setItemProgress(ui, 0, "Cancelled");
            cancel.classList.add("hidden");
        }
    });

    download.addEventListener("click", () => {
        if (ui.result) {
            downloadVideo(ui.result);
        }
    });

    return ui;
}


// ==========================================
// SELECT VIDEOS
// ==========================================

el("compressFiles").addEventListener("change", event => {
    if (compressionRunning) return;

    let files = Array.from(event.target.files);

    if (files.length > MAX_FILES) {
        alert("You can select a maximum of 15 videos.");
        files = files.slice(0, MAX_FILES);
    }

    const oversized = files.filter(file => file.size > MAX_SIZE);

    if (oversized.length) {
        alert(
            "Files larger than 3 GB will be excluded:\n" +
            oversized.map(file => file.name).join("\n")
        );

        files = files.filter(file => file.size <= MAX_SIZE);
    }

    selectedFiles = files;
    compressedFiles = [];

    compressionUI = [];
    clearOldDownloads();

    el("compressionPreviews").replaceChildren();
    el("compressionResults").replaceChildren();

    el("compressStatus").textContent = "";
    el("compressStatus").classList.remove("success-text");

    setProgress("compress", 0, "Ready");

    el("compressList").textContent = files.length
        ? files.length + " video(s) selected."
        : "No videos selected.";

    el("compressBtn").disabled = !files.length;

    renderIndividualTargets();

    files.forEach((file, index) => {
        const ui = createCompressionPreview(file, index);

        compressionUI.push(ui);
        el("compressionPreviews").appendChild(ui.card);
    });
});


// ==========================================
// INDIVIDUAL TARGET SIZE INPUTS
// ==========================================

function renderIndividualTargets() {
    const container = el("individualTargetList");

    container.replaceChildren();

    selectedFiles.forEach((file, index) => {
        const item = document.createElement("div");
        item.className = "target-item";

        const details = document.createElement("div");

        const name = document.createElement("strong");
        name.textContent = file.name;

        const size = document.createElement("small");
        size.textContent = "Original: " + formatBytes(file.size);

        details.append(name, document.createElement("br"), size);

        const input = document.createElement("input");

        input.type = "number";
        input.min = "1";
        input.step = "1";
        input.value = "10";
        input.className = "individual-size";
        input.dataset.index = index;

        input.setAttribute(
            "aria-label",
            "Target size for " + file.name
        );

        item.append(details, input);
        container.appendChild(item);
    });
}


// ==========================================
// TARGET SIZE CALCULATION
// ==========================================

async function calculateTargets() {
    const mode = getMode();

    if (mode === "individual") {
        const inputs = Array.from(
            document.querySelectorAll(".individual-size")
        );

        const targets = inputs.map(input => Number(input.value));

        if (
            targets.length !== selectedFiles.length ||
            targets.some(value =>
                !Number.isFinite(value) || value <= 0
            )
        ) {
            throw new Error(
                "Enter a valid target size for every video."
            );
        }

        return targets;
    }

    // The same target is applied separately to EVERY video.
    // It is NOT divided by the number of selected videos.

    const targetMB = Number(el("combinedTargetMb").value);

    if (!Number.isFinite(targetMB) || targetMB <= 0) {
        throw new Error("Enter a valid target size per video.");
    }

    return selectedFiles.map(() => targetMB);
}


// ==========================================
// INDIVIDUAL VIDEO DOWNLOAD
// ==========================================

function downloadVideo(file) {
    if (!file || !file.blob) return;

    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = file.name;

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(url), 60000);
}


// ==========================================
// SHOW COMPRESSION RESULT IN ITS OWN CARD
// ==========================================

function showResult(file, output, target, ui) {
    const originalSize = file.size;
    const finalSize = output.finalSize;

    const percentage =
        ((originalSize - finalSize) / originalSize) * 100;

    const original = document.createElement("div");
    original.textContent =
        "Original size: " + formatBytes(originalSize);

    const final = document.createElement("div");
    final.textContent =
        "Final size: " + formatBytes(finalSize);

    const targetLine = document.createElement("div");
    targetLine.textContent =
        "Target size: " + target.toFixed(2) + " MB";

    const reduction = document.createElement("div");

    reduction.textContent = percentage >= 0
        ? "Size reduced by: " + percentage.toFixed(1) + "%"
        : "Size increased by: " + Math.abs(percentage).toFixed(1) + "%";

    ui.details.replaceChildren(
        original,
        final,
        targetLine,
        reduction
    );

    ui.details.classList.remove("hidden");

    ui.status.textContent = "✓ Compression successful";
    ui.status.classList.add("success-text");

    setItemProgress(ui, 100, "Completed");

    ui.completed = true;
    ui.processing = false;
    ui.result = output;

    ui.cancel.classList.add("hidden");
    ui.download.classList.remove("hidden");

    ui.card.classList.add("completed-card");
}


// ==========================================
// CANCEL ALL
// ==========================================

el("cancelAllBtn").addEventListener("click", () => {
    if (!compressionRunning || compressionCancelled) return;

    compressionCancelled = true;

    el("cancelAllBtn").disabled = true;
    el("cancelAllBtn").textContent = "Cancelling remaining videos...";

    el("compressStatus").textContent =
        "Cancel All requested. The current video will finish its active processing step; remaining videos will be skipped.";

    compressionUI.forEach((ui, index) => {
        if (
            !ui.completed &&
            !ui.cancelled &&
            index !== activeCompressionIndex
        ) {
            ui.cancelled = true;
            ui.cancel.disabled = true;
            ui.cancel.classList.add("hidden");

            ui.status.textContent = "Cancelled - waiting to be skipped.";
            setItemProgress(ui, 0, "Cancelled");
        }
    });
});


// ==========================================
// COMPRESS VIDEOS
// ==========================================

el("compressBtn").addEventListener("click", async () => {
    if (!selectedFiles.length || compressionRunning) return;

    const button = el("compressBtn");

    button.disabled = true;

    compressionRunning = true;
    compressionCancelled = false;
    activeCompressionIndex = -1;

    compressedFiles = [];

    clearOldDownloads();

    el("compressionResults").replaceChildren();

    el("compressFiles").disabled = true;
    el("individualTargets").classList.add("locked-controls");
    el("combinedTargets").classList.add("locked-controls");

    document.querySelectorAll(
        'input[name="compressionMode"]'
    ).forEach(radio => {
        radio.disabled = true;
    });

    el("cancelAllBtn").classList.remove("hidden");
    el("cancelAllBtn").disabled = false;
    el("cancelAllBtn").textContent = "Cancel All";

    el("compressStatus").textContent = "";
    el("compressStatus").classList.remove("success-text");

    compressionUI.forEach(ui => {
        ui.cancelled = false;
        ui.completed = false;
        ui.processing = false;
        ui.result = null;

        ui.cancel.classList.remove("hidden");
        ui.cancel.disabled = false;
        ui.cancel.textContent = "Cancel";

        ui.download.classList.add("hidden");
        ui.details.classList.add("hidden");

        ui.status.textContent = "Waiting for compression.";
        ui.status.classList.remove("success-text");

        ui.card.classList.remove("completed-card");

        setItemProgress(ui, 0, "Waiting");
    });

    setProgress("compress", 0, "Preparing");

    let ffmpeg;

    try {
        const targets = await calculateTargets();

        if (compressionCancelled) {
            throw new Error("COMPRESSION_CANCELLED");
        }

        el("compressStatus").textContent = "Loading video engine...";

        ffmpeg = await getFFmpeg(
            () => {},
            message => console.log("FFmpeg:", message)
        );

        if (compressionCancelled) {
            throw new Error("COMPRESSION_CANCELLED");
        }

        for (let index = 0; index < selectedFiles.length; index++) {
            const file = selectedFiles[index];
            const targetMB = targets[index];
            const ui = compressionUI[index];

            if (compressionCancelled) break;

            if (ui.cancelled) {
                ui.status.textContent = "Video skipped.";
                setItemProgress(ui, 0, "Cancelled");
                ui.cancel.classList.add("hidden");
                continue;
            }

            activeCompressionIndex = index;
            ui.processing = true;

            el("compressStatus").textContent =
                "Compressing " + (index + 1) +
                " of " + selectedFiles.length +
                ": " + file.name;

            ui.status.textContent = "Preparing video...";
            setItemLoading(ui, "Preparing");

            const input =
                "source_" + index + "." + getExtension(file.name);

            const output = "compressed_" + (index + 1) + ".mp4";

            let removeProgressListener = null;

            try {
                const duration = await getDuration(file);

                if (compressionCancelled || ui.cancelled) {
                    ui.status.textContent = "Video cancelled.";
                    setItemProgress(ui, 0, "Cancelled");
                    ui.cancel.classList.add("hidden");
                    continue;
                }

                const audioKbps = 96;

                const videoKbps = Math.max(
                    100,
                    Math.floor(
                        (targetMB * 8192 / duration) -
                        audioKbps -
                        12
                    )
                );

                ui.status.textContent = "Loading video into processor...";
                setItemLoading(ui, "Loading video");

                const inputData = new Uint8Array(
                    await file.arrayBuffer()
                );

                if (compressionCancelled || ui.cancelled) {
                    ui.status.textContent = "Video cancelled.";
                    setItemProgress(ui, 0, "Cancelled");
                    ui.cancel.classList.add("hidden");
                    continue;
                }

                await ffmpeg.writeFile(input, inputData);

                if (compressionCancelled || ui.cancelled) {
                    ui.status.textContent = "Video cancelled.";
                    setItemProgress(ui, 0, "Cancelled");
                    ui.cancel.classList.add("hidden");
                    continue;
                }

                ui.status.textContent =
                    "Compressing video. Please wait...";

                setItemLoading(ui, "Compressing");

                removeProgressListener = attachFFmpegProgress(
                    ffmpeg,
                    percentage => {
                        if (ui.cancelled || compressionCancelled) return;

                        setItemProgress(
                            ui,
                            percentage,
                            "Compressing"
                        );

                        const overall =
                            ((index + percentage / 100) /
                            selectedFiles.length) * 100;

                        setProgress(
                            "compress",
                            overall,
                            "Video " + (index + 1) +
                            " of " + selectedFiles.length
                        );
                    }
                );

                await ffmpeg.exec([
                    "-i", input,

                    "-map", "0:v:0?",
                    "-map", "0:a:0?",

                    "-c:v", "libx264",
                    "-preset", "ultrafast",
                    "-threads", "0",

                    "-b:v", videoKbps + "k",
                    "-maxrate", videoKbps + "k",
                    "-bufsize", (videoKbps * 2) + "k",

                    "-c:a", "aac",
                    "-b:a", audioKbps + "k",

                    "-movflags", "+faststart",

                    output
                ]);

                if (compressionCancelled || ui.cancelled) {
                    ui.status.textContent =
                        "Video cancelled. Output discarded.";

                    setItemProgress(ui, 0, "Cancelled");
                    ui.cancel.classList.add("hidden");
                    continue;
                }

                const data = await ffmpeg.readFile(output);

                if (compressionCancelled || ui.cancelled) {
                    ui.status.textContent =
                        "Video cancelled. Output discarded.";

                    setItemProgress(ui, 0, "Cancelled");
                    ui.cancel.classList.add("hidden");
                    continue;
                }

                const outputBlob = new Blob(
                    [data],
                    { type: "video/mp4" }
                );

                const result = {
                    name: safeFilename(file.name) + "-compressed.mp4",
                    blob: outputBlob,
                    originalSize: file.size,
                    finalSize: outputBlob.size,
                    targetMB
                };

                compressedFiles.push(result);

                showResult(file, result, targetMB, ui);

                el("compressStatus").textContent =
                    "Completed " + compressedFiles.length +
                    " video(s).";

            } catch (error) {
                console.error("Video compression error:", file.name, error);

                ui.status.textContent =
                    "Compression failed: " + error.message;

                setItemProgress(ui, 0, "Failed");

                ui.cancel.classList.add("hidden");

            } finally {
                if (removeProgressListener) {
                    removeProgressListener();
                }

                try {
                    await ffmpeg.deleteFile(input);
                } catch (_) {}

                try {
                    await ffmpeg.deleteFile(output);
                } catch (_) {}

                ui.processing = false;
            }

            const overallProgress =
                ((index + 1) / selectedFiles.length) * 100;

            setProgress(
                "compress",
                overallProgress,
                "Processed " + (index + 1) +
                " of " + selectedFiles.length
            );

            if (compressionCancelled) break;
        }

        const cancelledCount = compressionUI.filter(
            ui => ui.cancelled
        ).length;

        const failedCount = compressionUI.filter(
            ui =>
                !ui.completed &&
                !ui.cancelled &&
                ui.status.textContent.startsWith("Compression failed")
        ).length;

        const completedCount = compressedFiles.length;

        if (compressionCancelled || cancelledCount) {
            el("compressStatus").textContent =
                "Finished. " + completedCount +
                " video(s) completed, " +
                cancelledCount + " video(s) cancelled" +
                (failedCount ? ", " + failedCount + " failed." : ".");

            setProgress(
                "compress",
                (completedCount / selectedFiles.length) * 100,
                "Finished"
            );

        } else {
            el("compressStatus").textContent =
                "✓ Successfully processed " +
                completedCount + " video(s)" +
                (failedCount ? ". " + failedCount + " failed." : "!");

            if (completedCount) {
                el("compressStatus").classList.add("success-text");
            }

            setProgress("compress", 100, "Completed");
        }

        if (compressedFiles.length) {
            prepareDownload();
        }

    } catch (error) {
        console.error("Compression error:", error);

        if (
            error.message === "COMPRESSION_CANCELLED" ||
            compressionCancelled
        ) {
            el("compressStatus").textContent =
                "Compression cancelled. " +
                compressedFiles.length +
                " video(s) completed successfully.";

            setProgress(
                "compress",
                (compressedFiles.length / selectedFiles.length) * 100,
                "Cancelled"
            );

        } else {
            el("compressStatus").textContent =
                "Compression stopped: " + error.message;

            setProgress("compress", 0, "Compression failed");
        }

        if (compressedFiles.length) {
            prepareDownload();
        }

    } finally {
        compressionRunning = false;
        activeCompressionIndex = -1;

        button.disabled = !selectedFiles.length;

        el("compressFiles").disabled = false;
        el("individualTargets").classList.remove("locked-controls");
        el("combinedTargets").classList.remove("locked-controls");

        document.querySelectorAll(
            'input[name="compressionMode"]'
        ).forEach(radio => {
            radio.disabled = false;
        });

        el("cancelAllBtn").classList.add("hidden");
        el("cancelAllBtn").disabled = false;
        el("cancelAllBtn").textContent = "Cancel All";

        compressionUI.forEach(ui => {
            ui.cancel.disabled = false;

            if (ui.completed || ui.cancelled) {
                ui.cancel.classList.add("hidden");
            }
        });
    }
});


// ==========================================
// SMART DOWNLOAD
// ==========================================

function prepareDownload() {
    if (!compressedFiles.length) return;

    clearOldDownloads();

    el("downloadArea").classList.remove("hidden");

    if (compressedFiles.length === 1) {
        el("downloadSingle").classList.remove("hidden");
    } else {
        el("downloadCompressed").classList.remove("hidden");
    }
}


// ==========================================
// DOWNLOAD SINGLE VIDEO
// ==========================================

el("downloadSingle").addEventListener("click", () => {
    if (compressedFiles.length !== 1) return;

    downloadVideo(compressedFiles[0]);
});


// ==========================================
// DOWNLOAD MULTIPLE VIDEOS AS ZIP
// ==========================================

el("downloadCompressed").addEventListener("click", async () => {
    if (!compressedFiles.length) return;

    if (!window.JSZip) {
        alert("ZIP library unavailable. Please refresh the page.");
        return;
    }

    const button = el("downloadCompressed");

    button.disabled = true;
    button.textContent = "Preparing ZIP...";

    try {
        const zip = new JSZip();
        const folder = zip.folder("compressed-videos");

        compressedFiles.forEach(file => {
            folder.file(file.name, file.blob);
        });

        const blob = await zip.generateAsync(
            {
                type: "blob",
                compression: "STORE"
            },
            metadata => {
                button.textContent =
                    "Preparing ZIP: " +
                    Math.round(metadata.percent) + "%";
            }
        );

        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");

        anchor.href = url;
        anchor.download = "compressed-videos.zip";

        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();

        setTimeout(() => URL.revokeObjectURL(url), 60000);

        button.textContent = "Download all compressed videos (ZIP)";

    } catch (error) {
        console.error(error);

        alert("ZIP creation failed: " + error.message);

        button.textContent = "Download all compressed videos (ZIP)";

    } finally {
        button.disabled = false;
    }
});
