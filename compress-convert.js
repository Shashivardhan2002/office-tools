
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
let convertPreviewUrl = null;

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
        const video = document.createElement("video");

        video.preload = "metadata";

        video.onloadedmetadata = () => {
            const duration = video.duration;

            URL.revokeObjectURL(url);

            resolve(
                Number.isFinite(duration) && duration > 0
                    ? duration
                    : 60
            );
        };

        video.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(60);
        };

        video.src = url;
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
    ui.progressBar.classList.remove("indeterminate");

    ui.progressBar.style.width =
        Math.max(0, Math.min(100, percentage)) + "%";

    ui.percent.textContent = Math.round(percentage) + "%";
    ui.progressText.textContent = message;
}

function setItemLoading(ui, message) {
    ui.progressBar.style.width = "35%";
    ui.progressBar.classList.add("indeterminate");

    ui.percent.textContent = "…";
    ui.progressText.textContent = message;
}


// ==========================================
// VIDEO CONVERTER PREVIEW
// ==========================================

function clearConvertPreview() {
    if (convertPreviewUrl) {
        URL.revokeObjectURL(convertPreviewUrl);
        convertPreviewUrl = null;
    }

    el("convertPreview").removeAttribute("src");
    el("convertPreview").load();

    el("convertPreviewArea").classList.add("hidden");
    el("convertDownload").classList.add("hidden");
    el("cancelConvertBtn").classList.add("hidden");
}

el("convertFile").addEventListener("change", event => {
    if (convertRunning) return;

    convertFile = event.target.files[0] || null;

    clearConvertPreview();

    if (!convertFile) {
        el("convertInfo").textContent = "No video selected.";
        el("convertBtn").disabled = true;
        return;
    }

    if (convertFile.size > MAX_SIZE) {
        alert("Video exceeds the maximum 3 GB limit.");

        convertFile = null;
        event.target.value = "";

        el("convertBtn").disabled = true;
        return;
    }

    convertPreviewUrl = URL.createObjectURL(convertFile);

    el("convertPreview").src = convertPreviewUrl;
    el("convertPreviewArea").classList.remove("hidden");

    el("convertInfo").textContent =
        convertFile.name + " · " + formatBytes(convertFile.size);

    el("convertBtn").disabled = false;
    el("convertStatus").textContent = "";

    el("convertItemStatus").textContent = "Ready to convert.";

    el("convertItemProgress").classList.remove("indeterminate");
    el("convertItemProgress").style.width = "0%";

    el("convertItemProgressText").textContent = "Ready";
    el("convertItemPercent").textContent = "0%";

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

    el("convertStatus").textContent =
        "Cancelling conversion...";
});


// ==========================================
// VIDEO CONVERTER
// ==========================================

el("convertBtn").addEventListener("click", async () => {
    if (!convertFile || convertRunning) return;

    const button = el("convertBtn");

    convertRunning = true;
    convertCancelled = false;

    button.disabled = true;

    el("convertDownload").classList.add("hidden");

    el("cancelConvertBtn").classList.remove("hidden");
    el("cancelConvertBtn").disabled = false;
    el("cancelConvertBtn").textContent = "Cancel Conversion";

    el("convertItemStatus").textContent = "Loading video engine...";

    el("convertItemProgress").classList.remove("indeterminate");
    el("convertItemProgress").style.width = "0%";

    el("convertItemProgressText").textContent = "Initializing";
    el("convertItemPercent").textContent = "0%";

    setProgress("convert", 0, "Initializing");

    let ffmpeg;
    let input;
    let output;

    try {
        ffmpeg = await getFFmpeg(
            percentage => {
                if (convertCancelled) return;

                const value = Math.max(0, Math.min(100, percentage));

                el("convertItemProgress").classList.remove("indeterminate");
                el("convertItemProgress").style.width = value + "%";

                el("convertItemPercent").textContent =
                    Math.round(value) + "%";

                el("convertItemProgressText").textContent =
                    "Converting video";

                setProgress("convert", value, "Converting video");
            },
            message => console.log("FFmpeg:", message)
        );

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        const extension = getExtension(convertFile.name);

        input = "convert_input." + extension;

        const format = el("convertFormat").value;

        output = "converted_video." + format;

        el("convertItemStatus").textContent =
            "Preparing " + convertFile.name + "...";

        const inputData = new Uint8Array(
            await convertFile.arrayBuffer()
        );

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        await ffmpeg.writeFile(input, inputData);

        if (convertCancelled) {
            throw new Error("CONVERSION_CANCELLED");
        }

        let args = [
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

        setItemLoading({
            progressBar: el("convertItemProgress"),
            percent: el("convertItemPercent"),
            progressText: el("convertItemProgressText")
        }, "Converting");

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

        const url = URL.createObjectURL(blob);

        const download = el("convertDownload");

        download.href = url;

        download.download =
            safeFilename(convertFile.name) + "." + format;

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

            el("convertStatus").textContent =
                "Conversion failed: " + error.message;

            setProgress("convert", 0, "Failed");
        }

    } finally {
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
        button.disabled = false;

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
// CREATE COMPRESSION PREVIEW CARDS
// ==========================================

function createCompressionPreview(file, index) {
    const card = document.createElement("div");
    card.className = "preview-card";

    const title = document.createElement("strong");
    title.textContent = (index + 1) + ". " + file.name;

    const video = document.createElement("video");
    video.className = "preview-video";
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";

    const previewUrl = URL.createObjectURL(file);
    video.src = previewUrl;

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
    cancel.className = "secondary";
    cancel.textContent = "Cancel";
    cancel.disabled = false;

    const download = document.createElement("button");
    download.type = "button";
    download.textContent = "Download";
    download.classList.add("hidden");

    actions.append(cancel, download);

    card.append(
        title,
        video,
        progressWrapper,
        progressLabel,
        status,
        actions
    );

    const ui = {
        card,
        video,
        previewUrl,
        progressBar,
        progressText,
        percent,
        status,
        cancel,
        download,
        cancelled: false,
        completed: false,
        result: null
    };

    cancel.addEventListener("click", () => {
        if (ui.completed || ui.cancelled || !compressionRunning) {
            return;
        }

        ui.cancelled = true;

        cancel.disabled = true;
        cancel.textContent = "Cancelling...";

        if (activeCompressionIndex === index) {
            status.textContent =
                "Cancellation requested. Waiting for the current operation to finish...";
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

    compressionUI.forEach(ui => {
        if (ui.previewUrl) {
            URL.revokeObjectURL(ui.previewUrl);
        }
    });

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

    const totalTarget = Number(el("combinedTargetMb").value);

    if (!Number.isFinite(totalTarget) || totalTarget <= 0) {
        throw new Error("Enter a valid combined target size.");
    }

    el("compressStatus").textContent =
        "Checking video durations...";

    const durations = await Promise.all(
        selectedFiles.map(file => getDuration(file))
    );

    const totalDuration = durations.reduce(
        (sum, duration) => sum + duration,
        0
    );

    return durations.map(duration =>
        totalTarget * (duration / totalDuration)
    );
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
// SHOW COMPRESSION RESULT
// ==========================================

function showResult(file, output, target, ui) {
    const originalSize = file.size;
    const finalSize = output.finalSize;

    const percentage =
        ((originalSize - finalSize) / originalSize) * 100;

    const details = document.createElement("div");
    details.className = "result-details";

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

    details.append(original, final, targetLine, reduction);

    ui.status.textContent = "✓ Compression successful";
    ui.status.classList.add("success-text");

    setItemProgress(ui, 100, "Completed");

    ui.completed = true;
    ui.result = output;

    ui.cancel.classList.add("hidden");
    ui.download.classList.remove("hidden");

    const resultItem = document.createElement("div");
    resultItem.className = "result-item success";

    const title = document.createElement("strong");
    title.textContent = file.name;

    const downloadButton = document.createElement("button");
    downloadButton.type = "button";
    downloadButton.textContent = "Download this video";
    downloadButton.style.marginTop = "10px";

    downloadButton.addEventListener("click", () => {
        downloadVideo(output);
    });

    resultItem.append(title, details, downloadButton);

    el("compressionResults").appendChild(resultItem);
}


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

    el("compressStatus").textContent = "";
    el("compressStatus").classList.remove("success-text");

    compressionUI.forEach(ui => {
        ui.cancelled = false;
        ui.completed = false;
        ui.result = null;

        ui.cancel.classList.remove("hidden");
        ui.cancel.disabled = false;
        ui.cancel.textContent = "Cancel";

        ui.download.classList.add("hidden");

        ui.status.textContent = "Waiting for compression.";

        ui.status.classList.remove("success-text");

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

            if (ui.cancelled) {
                ui.status.textContent = "Video skipped.";
                setItemProgress(ui, 0, "Cancelled");
                ui.cancel.classList.add("hidden");
                continue;
            }

            activeCompressionIndex = index;

            ui.cancel.disabled = false;

            el("compressStatus").textContent =
                "Compressing " + (index + 1) +
                " of " + selectedFiles.length +
                ": " + file.name;

            ui.status.textContent = "Preparing video...";
            setItemLoading(ui, "Preparing");

            const duration = await getDuration(file);

            if (ui.cancelled) {
                ui.status.textContent = "Video cancelled.";
                setItemProgress(ui, 0, "Cancelled");
                ui.cancel.classList.add("hidden");
                continue;
            }

            const input =
                "source_" + index + "." + getExtension(file.name);

            const output = "compressed_" + (index + 1) + ".mp4";

            const audioKbps = 96;

            const videoKbps = Math.max(
                100,
                Math.floor(
                    (targetMB * 8192 / duration) -
                    audioKbps -
                    12
                )
            );

            try {
                ui.status.textContent = "Loading video into processor...";
                setItemLoading(ui, "Loading video");

                const inputData = new Uint8Array(
                    await file.arrayBuffer()
                );

                if (ui.cancelled) {
                    ui.status.textContent = "Video cancelled.";
                    setItemProgress(ui, 0, "Cancelled");
                    continue;
                }

                await ffmpeg.writeFile(input, inputData);

                if (ui.cancelled) {
                    ui.status.textContent = "Video cancelled.";
                    setItemProgress(ui, 0, "Cancelled");
                    continue;
                }

                ui.status.textContent =
                    "Compressing video. Please wait...";

                setItemLoading(ui, "Compressing");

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

                if (ui.cancelled) {
                    ui.status.textContent =
                        "Video cancelled. Output discarded.";

                    setItemProgress(ui, 0, "Cancelled");
                    continue;
                }

                const data = await ffmpeg.readFile(output);

                if (ui.cancelled) {
                    ui.status.textContent =
                        "Video cancelled. Output discarded.";

                    setItemProgress(ui, 0, "Cancelled");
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

            } finally {
                try {
                    await ffmpeg.deleteFile(input);
                } catch (_) {}

                try {
                    await ffmpeg.deleteFile(output);
                } catch (_) {}
            }

            const finishedCount = index + 1;

            setProgress(
                "compress",
                (finishedCount / selectedFiles.length) * 100,
                "Processed " + finishedCount +
                " of " + selectedFiles.length
            );

            if (ui.cancelled && !ui.completed) {
                ui.cancel.classList.add("hidden");
            }
        }

        const cancelledCount = compressionUI.filter(
            ui => ui.cancelled
        ).length;

        if (cancelledCount) {
            el("compressStatus").textContent =
                "Finished with " + cancelledCount +
                " video(s) cancelled. " +
                compressedFiles.length +
                " video(s) completed successfully.";

            setProgress(
                "compress",
                (compressedFiles.length / selectedFiles.length) * 100,
                "Finished"
            );

        } else {
            el("compressStatus").textContent =
                "✓ Successfully compressed " +
                compressedFiles.length + " video(s)!";

            el("compressStatus").classList.add("success-text");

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

        button.disabled = false;

        compressionUI.forEach(ui => {
            ui.cancel.disabled = false;
            ui.cancel.classList.add("hidden");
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
