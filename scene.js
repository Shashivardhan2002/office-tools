
const $ = id => document.getElementById(id);

let frames = [];
let videoUrl = null;

const player = $('player');

// --------------------------------------------------
// UTILITIES
// --------------------------------------------------

function safeName(n) {
    return (n || 'scene')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-z0-9_-]+/gi, '_')
        .slice(0, 70) || 'scene';
}

function clock(s) {
    if (!isFinite(s)) return '00:00';

    return String(Math.floor(s / 60)).padStart(2, '0') +
        ':' +
        String(Math.floor(s % 60)).padStart(2, '0');
}

function loadImg(src) {
    return new Promise((res, rej) => {
        const i = new Image();

        i.onload = () => res(i);
        i.onerror = rej;
        i.src = src;
    });
}

function canvasToBlob(canvas, type = 'image/png', quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) resolve(blob);
            else reject(new Error('Image conversion failed.'));
        }, type, quality);
    });
}

// --------------------------------------------------
// ADD FRAME
// --------------------------------------------------

function addFrame(url, w, h, sourceName = 'scene', blob = null) {
    frames.push({ url, w, h, sourceName, blob });
    render();
}

// --------------------------------------------------
// VIDEO UPLOAD
// --------------------------------------------------

$('videoFile').addEventListener('change', e => {
    const f = e.target.files[0];
    if (!f) return;

    if (!/\.mp4$/i.test(f.name) && f.type !== 'video/mp4') {
        alert('Please choose an MP4 video.');
        e.target.value = '';
        return;
    }

    if (videoUrl) URL.revokeObjectURL(videoUrl);

    videoUrl = URL.createObjectURL(f);
    player.src = videoUrl;

    $('fileInfo').textContent =
        f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB';

    $('capture').disabled = false;

    frames.forEach(f => {
        if (f.blob && f.url.startsWith('blob:')) {
            URL.revokeObjectURL(f.url);
        }
    });

    frames = [];
    render();

    $('sceneStatus').textContent =
        'Video ready. Capture frames or add image files.';
});

// --------------------------------------------------
// VIDEO SEEK AND TIME
// --------------------------------------------------

player.addEventListener('timeupdate', () => {
    if (player.duration) {
        $('seek').value =
            Math.round(player.currentTime / player.duration * 1000);

        $('timeLabel').textContent =
            clock(player.currentTime) + ' / ' + clock(player.duration);
    }
});

$('seek').addEventListener('input', () => {
    if (player.duration) {
        player.currentTime =
            Number($('seek').value) / 1000 * player.duration;
    }
});

// --------------------------------------------------
// REMOVE LETTERBOX BARS
// --------------------------------------------------

function trimLetterbox(c) {
    const x = c.getContext('2d', { willReadFrequently: true });
    const w = c.width;
    const h = c.height;
    const d = x.getImageData(0, 0, w, h).data;

    const rowBlack = y => {
        let n = 0;

        for (let xx = 0; xx < w; xx++) {
            const i = (y * w + xx) * 4;

            const lum =
                0.2126 * d[i] +
                0.7152 * d[i + 1] +
                0.0722 * d[i + 2];

            if (lum < 16) n++;
        }

        return n / w > 0.995;
    };

    let top = 0;
    let bottom = h - 1;

    const limit = Math.floor(h * 0.2);

    while (top < limit && rowBlack(top)) top++;

    while (bottom > h - limit && rowBlack(bottom)) bottom--;

    if (
        (top === 0 && bottom === h - 1) ||
        bottom - top < h * 0.6
    ) {
        return c;
    }

    const out = document.createElement('canvas');

    out.width = w;
    out.height = bottom - top + 1;

    out.getContext('2d').drawImage(
        c,
        0, top, w, out.height,
        0, 0, w, out.height
    );

    return out;
}

// --------------------------------------------------
// CAPTURE VIDEO FRAME
// --------------------------------------------------

$('capture').onclick = () => {
    if (!player.videoWidth) return;

    const c = document.createElement('canvas');

    c.width = player.videoWidth;
    c.height = player.videoHeight;

    c.getContext('2d').drawImage(player, 0, 0);

    const clean = trimLetterbox(c);

    const blobUrl = clean.toDataURL('image/jpeg', 0.94);

    addFrame(
        blobUrl,
        clean.width,
        clean.height,
        'video-scene-' + (frames.length + 1) + '.jpg'
    );

    $('sceneStatus').textContent =
        'Captured video scene ' +
        frames.length +
        ' at ' +
        clock(player.currentTime);
};

// --------------------------------------------------
// ADD IMAGE FILES
// --------------------------------------------------

$('sceneImages').addEventListener('change', async e => {
    const files = Array.from(e.target.files || []);

    let added = 0;

    for (const file of files) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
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
        } catch (err) {
            console.warn('Could not load image', file.name, err);
        }
    }

    $('imageStatus').textContent = added
        ? `Added ${added} image(s) to the storyboard.`
        : 'No supported images were added.';

    e.target.value = '';
});

// --------------------------------------------------
// CLEAR ALL SCENES
// --------------------------------------------------

$('clearScenes').onclick = () => {
    frames.forEach(f => {
        if (f.blob && f.url.startsWith('blob:')) {
            URL.revokeObjectURL(f.url);
        }
    });

    frames = [];

    render();

    $('imageStatus').textContent = 'All scenes cleared.';
};

// --------------------------------------------------
// RENDER INDIVIDUAL STILLS
// --------------------------------------------------

function render() {
    $('emptyStills').classList.toggle(
        'hidden',
        frames.length > 0
    );

    $('downloadAll').disabled =
        $('downloadOriginal').disabled =
        $('download684').disabled =
        !frames.length;

    $('clearScenes').disabled = !frames.length;

    $('stills').innerHTML = '';

    frames.forEach((f, i) => {
        const d = document.createElement('div');
        d.className = 'still';

        const im = document.createElement('img');
        im.src = f.url;
        im.alt = 'Scene ' + (i + 1);

        const a = document.createElement('a');

        a.className = 'dl';
        a.href = f.url;

        a.download =
            'office-tools-scene-' +
            String(i + 1).padStart(2, '0') +
            (
                f.blob
                    ? '.' + (
                        f.blob.type.split('/')[1] === 'jpeg'
                            ? 'jpg'
                            : f.blob.type.split('/')[1]
                    )
                    : '.jpg'
            );

        a.title = 'Download scene';
        a.textContent = '↓';

        d.append(im, a);

        $('stills').appendChild(d);
    });

    drawStoryboard();
}

// --------------------------------------------------
// STORYBOARD COLUMNS
// --------------------------------------------------

function getCols() {
    return $('layout').value === '2x2' ? 2 : 3;
}

// --------------------------------------------------
// STORYBOARD PREVIEW
// NO GAPS + CENTRED INCOMPLETE ROWS
// --------------------------------------------------

function drawStoryboard() {
    const host = $('storyboard');

    host.innerHTML = '';

    if (!frames.length) return;

    const cols = getCols();

    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.gap = '0';
    host.style.margin = '0';
    host.style.padding = '0';

    for (let i = 0; i < frames.length; i += cols) {
        const row = document.createElement('div');

        row.className = 'story-row';

        row.style.display = 'grid';
        row.style.gridTemplateColumns =
            `repeat(${cols}, minmax(0, 1fr))`;

        row.style.gap = '0';
        row.style.width = '100%';
        row.style.margin = '0';
        row.style.padding = '0';

        const batch = frames.slice(i, i + cols);

        const offset = batch.length < cols
            ? Math.floor((cols - batch.length) / 2)
            : 0;

        batch.forEach((f, j) => {
            const cell = document.createElement('div');

            cell.className = 'story-cell';

            cell.style.gridColumn = String(offset + j + 1);
            cell.style.width = '100%';
            cell.style.minWidth = '0';
            cell.style.margin = '0';
            cell.style.padding = '0';
            cell.style.border = '0';
            cell.style.lineHeight = '0';

            const im = document.createElement('img');

            im.src = f.url;
            im.alt = 'Storyboard scene';

            im.style.display = 'block';
            im.style.width = '100%';
            im.style.height = 'auto';
            im.style.objectFit = 'contain';
            im.style.margin = '0';
            im.style.padding = '0';
            im.style.border = '0';

            cell.appendChild(im);
            row.appendChild(cell);
        });

        host.appendChild(row);
    }
}

$('layout').addEventListener('change', drawStoryboard);

// --------------------------------------------------
// CREATE STORYBOARD CANVAS
// --------------------------------------------------

async function makeBoard(width = null) {
    const imgs = await Promise.all(
        frames.map(f => loadImg(f.url))
    );

    const cols = getCols();

    const cellW = width
        ? width / cols
        : Math.max(...imgs.map(i => i.naturalWidth));

    const rows = [];

    for (let i = 0; i < imgs.length; i += cols) {
        const batch = imgs.slice(i, i + cols);

        const heights = batch.map(
            im => cellW * im.naturalHeight / im.naturalWidth
        );

        rows.push({
            batch,
            heights,
            h: Math.max(...heights)
        });
    }

    const canvas = document.createElement('canvas');

    canvas.width = Math.round(cellW * cols);

    canvas.height = Math.max(
        1,
        Math.ceil(rows.reduce((s, r) => s + r.h, 0))
    );

    const ctx = canvas.getContext('2d');

    let y = 0;

    for (const row of rows) {
        const offset = row.batch.length < cols
            ? Math.floor((cols - row.batch.length) / 2)
            : 0;

        row.batch.forEach((im, j) => {
            const h = row.heights[j];

            ctx.drawImage(
                im,
                (offset + j) * cellW,
                y,
                cellW,
                h
            );
        });

        y += row.h;
    }

    return await canvasToBlob(canvas);
}

// --------------------------------------------------
// DOWNLOAD STORYBOARD
// --------------------------------------------------

async function saveBoard(width, name) {
    $('storyStatus').textContent = 'Preparing storyboard…';

    try {
        const blob = await makeBoard(width);

        const a = document.createElement('a');
        const u = URL.createObjectURL(blob);

        a.href = u;
        a.download = name;
        a.click();

        setTimeout(() => URL.revokeObjectURL(u), 1500);

        $('storyStatus').textContent = 'Storyboard downloaded.';
    } catch (e) {
        $('storyStatus').textContent =
            'Could not create storyboard: ' + e.message;
    }
}

$('downloadOriginal').onclick = () =>
    saveBoard(null, 'office-tools-storyboard-original.png');

$('download684').onclick = () =>
    saveBoard(684, 'office-tools-storyboard-684px.png');

// --------------------------------------------------
// CONVERT EACH STILL TO PNG
// --------------------------------------------------

async function frameToPNG(frame) {
    const img = await loadImg(frame.url);

    const canvas = document.createElement('canvas');

    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;

    const ctx = canvas.getContext('2d');

    ctx.drawImage(img, 0, 0);

    return await canvasToBlob(canvas, 'image/png');
}

// --------------------------------------------------
// DOWNLOAD ALL SCENES AS ZIP
// NUMBERED PNG FILES
// --------------------------------------------------

$('downloadAll').onclick = async () => {
    if (!window.JSZip) {
        alert(
            'ZIP library could not load. Please check your internet connection.'
        );
        return;
    }

    const z = new JSZip();
    const folder = z.folder('office-tools');

    $('storyStatus').textContent = 'Preparing ZIP…';

    try {
        for (let i = 0; i < frames.length; i++) {
            const pngBlob = await frameToPNG(frames[i]);

            folder.file(
                `${i + 1}.png`,
                pngBlob
            );
        }

        const storyboardBlob = await makeBoard();

        folder.file(
            'storyboard.png',
            storyboardBlob
        );

        const zipBlob = await z.generateAsync({
            type: 'blob'
        });

        const url = URL.createObjectURL(zipBlob);

        const a = document.createElement('a');

        a.href = url;
        a.download = 'office-tools-scenes.zip';
        a.click();

        setTimeout(() => URL.revokeObjectURL(url), 1500);

        $('storyStatus').textContent =
            'ZIP downloaded successfully with numbered PNG scenes.';
    } catch (err) {
        console.error(err);

        $('storyStatus').textContent =
            'Could not create ZIP: ' + err.message;
    }
};
