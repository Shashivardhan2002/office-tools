"use strict";

const el = id => document.getElementById(id);

const MAX_SIZE = 3 * 1024 ** 3;
const MAX_FILES = 15;

let convertFile = null;
let selectedFiles = [];
let compressedFiles = [];
let singleDownloadUrl = null;

let compressionCancelled = false;
let compressionRunning = false;


// ==========================================
// CANCEL BUTTON
// ==========================================

const cancelButton = document.createElement("button");

cancelButton.type = "button";
cancelButton.textContent = "Cancel Compression";
cancelButton.className = el("compressBtn").className;
cancelButton.style.marginLeft = "10px";
cancelButton.classList.add("hidden");

el("compressBtn").insertAdjacentElement("afterend", cancelButton);

cancelButton.addEventListener("click", () => {

    if (!compressionRunning || compressionCancelled) return;

    compressionCancelled = true;

    cancelButton.textContent = "Cancelling...";
    cancelButton.disabled = true;

    el("compressStatus").textContent =
        "Cancellation requested. Finishing the current operation...";

});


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

    if (singleDownloadUrl) {

        URL.revokeObjectURL(singleDownloadUrl);
        singleDownloadUrl = null;

    }

    el("downloadArea").classList.add("hidden");
    el("downloadSingle").classList.add("hidden");
    el("downloadCompressed").classList.add("hidden");

}


// ==========================================
// VIDEO CONVERTER
// ==========================================

el("convertFile").addEventListener("change", event => {

    convertFile = event.target.files[0] || null;

    el("convertDownload").classList.add("hidden");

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

    el("convertInfo").textContent =
        convertFile.name + " · " + formatBytes(convertFile.size);

    el("convertBtn").disabled = false;

    el("convertStatus").textContent = "";

    setProgress("convert", 0, "Ready");

});


el("convertBtn").addEventListener("click", async () => {

    if (!convertFile) return;

    const button = el("convertBtn");

    button.disabled = true;

    el("convertDownload").classList.add("hidden");

    el("convertStatus").textContent = "Loading video engine...";

    setProgress("convert", 0, "Initializing");

    let ffmpeg;
    let input;
    let output;

    try {

        ffmpeg = await getFFmpeg(
            percentage => {

                setProgress(
                    "convert",
                    percentage,
                    "Processing video"
                );

            },
            message => {
                console.log("FFmpeg:", message);
            }
        );

        const extension = getExtension(convertFile.name);

        input = "convert_input." + extension;

        const format = el("convertFormat").value;

        output = "converted_video." + format;

        el("convertStatus").textContent =
            "Converting " + convertFile.name + "...";

        await ffmpeg.writeFile(
            input,
            new Uint8Array(await convertFile.arrayBuffer())
        );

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

        await ffmpeg.exec(args);

        const data = await ffmpeg.readFile(output);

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

        el("convertStatus").textContent =
            "✓ Conversion successful! Final size: " +
            formatBytes(blob.size);

        setProgress("convert", 100, "Completed");

    } catch (error) {

        console.error(error);

        el("convertStatus").textContent =
            "Conversion failed: " + error.message;

        setProgress("convert", 0, "Failed");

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

        button.disabled = false;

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
// SELECT VIDEOS
// ==========================================

el("compressFiles").addEventListener("change", event => {

    if (compressionRunning) return;

    let files = Array.from(event.target.files);

    if (files.length > MAX_FILES) {

        alert("You can select a maximum of 15 videos.");

        files = files.slice(0, MAX_FILES);

    }

    const oversized = files.filter(
        file => file.size > MAX_SIZE
    );

    if (oversized.length) {

        alert(
            "Files larger than 3 GB will be excluded:\n" +
            oversized.map(file => file.name).join("\n")
        );

        files = files.filter(
            file => file.size <= MAX_SIZE
        );

    }

    selectedFiles = files;

    compressedFiles = [];

    clearOldDownloads();

    el("compressionResults").replaceChildren();

    el("compressStatus").textContent = "";

    el("compressStatus").classList.remove("success-text");

    setProgress("compress", 0, "Ready");

    el("compressList").textContent = files.length
        ? files.length + " video(s) selected: " +
          files.map(file => file.name).join(" · ")
        : "No videos selected.";

    el("compressBtn").disabled = !files.length;

    renderIndividualTargets();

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

    const totalTarget = Number(
        el("combinedTargetMb").value
    );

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

    return durations.map(duration => {

        return totalTarget * (duration / totalDuration);

    });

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

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 60000);

}


// ==========================================
// COMPRESSION RESULTS
// ==========================================

function showResult(file, output, target) {

    const originalSize = file.size;

    const finalSize = output.finalSize;

    const percentage =
        ((originalSize - finalSize) / originalSize) * 100;

    const item = document.createElement("div");

    item.className = "result-item success";

    const title = document.createElement("strong");

    title.textContent = file.name;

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

    if (percentage >= 0) {

        reduction.textContent =
            "Size reduced by: " + percentage.toFixed(1) + "%";

    } else {

        reduction.textContent =
            "Size increased by: " +
            Math.abs(percentage).toFixed(1) + "%";

    }

    const success = document.createElement("div");

    success.className = "success-text";

    success.textContent = "✓ Compression successful";

    const downloadButton = document.createElement("button");

    downloadButton.type = "button";

    downloadButton.textContent = "Download this video";

    downloadButton.style.marginTop = "10px";

    downloadButton.addEventListener("click", () => {

        downloadVideo(output);

    });

    details.append(
        original,
        final,
        targetLine,
        reduction,
        success
    );

    item.append(
        title,
        details,
        downloadButton
    );

    el("compressionResults").appendChild(item);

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

    cancelButton.classList.remove("hidden");
    cancelButton.disabled = false;
    cancelButton.textContent = "Cancel Compression";

    compressedFiles = [];

    clearOldDownloads();

    el("compressionResults").replaceChildren();

    el("compressStatus").textContent = "";

    el("compressStatus").classList.remove("success-text");

    setProgress("compress", 0, "Preparing");

    let ffmpeg;

    try {

        const targets = await calculateTargets();

        if (compressionCancelled) {
            throw new Error("COMPRESSION_CANCELLED");
        }

        el("compressStatus").textContent =
            "Loading video engine...";

        ffmpeg = await getFFmpeg(
            percentage => {
                // Overall progress is updated in the loop below.
            },
            message => {
                console.log("FFmpeg:", message);
            }
        );

        if (compressionCancelled) {
            throw new Error("COMPRESSION_CANCELLED");
        }

        for (
            let index = 0;
            index < selectedFiles.length;
            index++
        ) {

            if (compressionCancelled) break;

            const file = selectedFiles[index];

            const targetMB = targets[index];

            const duration = await getDuration(file);

            if (compressionCancelled) break;

            const input =
                "source_" + index + "." +
                getExtension(file.name);

            const output =
                "compressed_" + (index + 1) + ".mp4";

            const audioKbps = 96;

            // Approximate target bitrate.
            const videoKbps = Math.max(
                100,
                Math.floor(
                    (targetMB * 8192 / duration) -
                    audioKbps -
                    12
                )
            );

            el("compressStatus").textContent =
                "Compressing " + (index + 1) +
                " of " + selectedFiles.length +
                ": " + file.name;

            try {

                await ffmpeg.writeFile(
                    input,
                    new Uint8Array(await file.arrayBuffer())
                );

                if (compressionCancelled) {
                    throw new Error("COMPRESSION_CANCELLED");
                }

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

                if (compressionCancelled) {
                    throw new Error("COMPRESSION_CANCELLED");
                }

                const data = await ffmpeg.readFile(output);

                const outputBlob = new Blob(
                    [data],
                    { type: "video/mp4" }
                );

                const outputName =
                    safeFilename(file.name) + "-compressed.mp4";

                const result = {
                    name: outputName,
                    blob: outputBlob,
                    originalSize: file.size,
                    finalSize: outputBlob.size,
                    targetMB: targetMB
                };

                compressedFiles.push(result);

                showResult(file, result, targetMB);

                el("compressStatus").textContent =
                    "Completed " + (index + 1) +
                    " of " + selectedFiles.length +
                    " videos.";

            } finally {

                try {
                    await ffmpeg.deleteFile(input);
                } catch (_) {}

                try {
                    await ffmpeg.deleteFile(output);
                } catch (_) {}

            }

            setProgress(
                "compress",
                ((index + 1) / selectedFiles.length) * 100,
                "Completed " + (index + 1) +
                " of " + selectedFiles.length
            );

        }

        if (compressionCancelled) {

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

            setProgress(
                "compress",
                0,
                "Compression failed"
            );

        }

        if (compressedFiles.length) {
            prepareDownload();
        }

    } finally {

        compressionRunning = false;

        button.disabled = false;

        cancelButton.classList.add("hidden");
        cancelButton.disabled = false;
        cancelButton.textContent = "Cancel Compression";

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

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 60000);

        button.textContent = "Download all compressed videos (ZIP)";

    } catch (error) {

        console.error(error);

        alert("ZIP creation failed: " + error.message);

        button.textContent = "Download all compressed videos (ZIP)";

    } finally {

        button.disabled = false;

    }

});
