const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const fg = require("fast-glob");
const { ROOT } = require("./config");

const EDITOR_PUBLIC = path.join(ROOT, "packages/node_modules/@node-red/editor-client/public");

// Text asset types that compress well. Already-compressed formats (woff2,
// png, ico) are left alone.
const GLOB = "**/*.{js,css,svg,json,html,map,md,ts,txt}";
// Below this size the compression savings do not cover the extra file handling.
const MIN_SIZE = 1024;

function brotli(buffer) {
    return new Promise((resolve, reject) => {
        zlib.brotliCompress(buffer, {
            params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
                [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buffer.length
            }
        }, (err, out) => err ? reject(err) : resolve(out));
    });
}

function gzip(buffer) {
    return new Promise((resolve, reject) => {
        zlib.gzip(buffer, { level: 9 }, (err, out) => err ? reject(err) : resolve(out));
    });
}

async function precompressOne(file) {
    const source = await fs.promises.readFile(file);
    if (source.length < MIN_SIZE) {
        return { in: 0, out: 0 };
    }
    const [br, gz] = await Promise.all([brotli(source), gzip(source)]);
    let written = 0;
    if (br.length < source.length) {
        await fs.promises.writeFile(file + ".br", br);
        written += br.length;
    }
    if (gz.length < source.length) {
        await fs.promises.writeFile(file + ".gz", gz);
        written += gz.length;
    }
    return { in: source.length, out: written };
}

async function precompress() {
    const files = await fg(GLOB, { cwd: EDITOR_PUBLIC, absolute: true });
    let totalIn = 0;
    let count = 0;
    let totalBr = 0;
    // A few at a time keeps memory bounded while still using the cores.
    const BATCH = 8;
    for (let i = 0; i < files.length; i += BATCH) {
        const results = await Promise.all(files.slice(i, i + BATCH).map(precompressOne));
        for (const r of results) {
            if (r.in > 0) {
                totalIn += r.in;
                totalBr += r.out;
                count++;
            }
        }
    }
    const mb = (b) => (b / 1024 / 1024).toFixed(2);
    console.log(`precompress: ${count} files, ${mb(totalIn)} MB -> ${mb(totalBr)} MB (.br + .gz siblings)`);
}

if (require.main === module) {
    precompress().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = precompress;
