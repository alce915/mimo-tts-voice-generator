#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const API_URL = "https://api.xiaomimimo.com/v1/chat/completions";
const PRESETS_DIR = path.resolve(__dirname, "presets");
const DEFAULT_VOICE = "mimo_default";
const DEFAULT_FORMAT = "wav";
const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_PAD_START_MS = 180;
const DEFAULT_PAD_END_MS = 260;
const DEFAULT_TRIM_START_MS = 0;
const DEFAULT_TRIM_END_MS = 0;
const MAX_PERSONA_CHARS = 6000;
const SUPPORTED_FORMATS = new Set(["wav", "mp3", "flac", "pcm16"]);
const VALUE_OPTIONS = new Set([
  "text",
  "out",
  "voice",
  "format",
  "style",
  "user",
  "persona-file",
  "api-key",
  "timeout",
  "pad-start-ms",
  "pad-end-ms",
  "trim-start-ms",
  "trim-end-ms",
  "preset",
  "list-presets",
]);

function printUsage() {
  console.log(`Usage:
  node mimotts.js --text "Hello and welcome to MiMo TTS" [options]

Options:
  --text <text>          Text to synthesize. Required.
  --out <path>           Output file path. Default: ./output.wav
  --voice <voice>        Built-in voice. Default: mimo_default
  --format <format>      Audio format: wav | mp3 | flac | pcm16. Default: wav
  --style <style>        Prepends <style>...</style> to the synthesized text.
  --user <text>          Optional user-context message to guide tone/style.
  --persona-file <path>  Markdown persona/profile file used to shape tone and delivery.
  --api-key <key>        API key. Overrides MIMO_API_KEY env lookup.
  --timeout <ms>         Request timeout in milliseconds. Default: 30000
  --pad-start-ms <ms>    Leading silence for wav output. Default: 180
  --pad-end-ms <ms>      Trailing silence for wav output. Default: 260
  --trim-start-ms <ms>   Hard-cut leading audio before padding. Default: 0
  --trim-end-ms <ms>     Hard-cut trailing audio before padding. Default: 0
  --preset <name>        Apply a saved voice preset, for example: daji_v5
  --list-presets         Show all available presets from ./presets
  --help                 Show this help.

Examples:
  node mimotts.js --text "Today is a great day to get started."
  node mimotts.js --text "Welcome to today's update." --style "Happy" --voice default_zh
  node mimotts.js --text "Hello from MiMo" --voice default_en --format mp3 --out demo.mp3
  node mimotts.js --text "主人，妲己来陪你了。" --persona-file ".\\人设资料\\001妲己.tts.md"
  node mimotts.js --text "既然来了，就别想着离开了。" --pad-start-ms 220 --pad-end-ms 320
  node mimotts.js --text "别怕，过来。" --trim-start-ms 20 --trim-end-ms 30
  node mimotts.js --preset daji_v5 --text "你若再看她一眼，我可要不高兴了。"
  node mimotts.js --list-presets
`);
}

function parseArgs(argv) {
  const args = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];

    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument: ${token}`);
    }

    const optionBody = token.slice(2);
    const eqIndex = optionBody.indexOf("=");
    const key = eqIndex >= 0 ? optionBody.slice(0, eqIndex) : optionBody;
    if (key === "help") {
      args.help = true;
      continue;
    }

    if (key === "list-presets") {
      args.listPresets = true;
      continue;
    }

    if (!VALUE_OPTIONS.has(key)) {
      throw new Error(`Unknown option: --${key}`);
    }

    if (eqIndex >= 0) {
      args[key] = optionBody.slice(eqIndex + 1);
      continue;
    }

    const value = argv[i + 1];
    if (!value) {
      throw new Error(`Missing value for --${key}`);
    }

    if (value.startsWith("--")) {
      const nextKey = value.slice(2).split("=")[0];
      if (nextKey === "help" || VALUE_OPTIONS.has(nextKey)) {
        throw new Error(`Missing value for --${key}`);
      }
    }

    args[key] = value;
    i += 1;
  }

  return args;
}

function getApiKey(explicitKey) {
  if (explicitKey) {
    return explicitKey.trim();
  }

  if (process.env.MIMO_API_KEY && process.env.MIMO_API_KEY.trim()) {
    return process.env.MIMO_API_KEY.trim();
  }

  throw new Error("Missing MiMo API key. Set MIMO_API_KEY or pass --api-key explicitly.");
}

function getTimeoutMs(rawValue) {
  if (rawValue === undefined) {
    return DEFAULT_TIMEOUT_MS;
  }

  const normalized = String(rawValue).trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Invalid timeout "${rawValue}". Use a positive integer in milliseconds.`);
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid timeout "${rawValue}". Use a positive integer in milliseconds.`);
  }

  return parsed;
}

function getPaddingMs(rawValue, defaultValue, optionName) {
  if (rawValue === undefined) {
    return defaultValue;
  }

  const normalized = String(rawValue).trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Invalid ${optionName} "${rawValue}". Use a non-negative integer in milliseconds.`);
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid ${optionName} "${rawValue}". Use a non-negative integer in milliseconds.`);
  }

  return parsed;
}

function listPresetFiles() {
  if (!fs.existsSync(PRESETS_DIR)) {
    return [];
  }

  return fs
    .readdirSync(PRESETS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.startsWith("_"))
    .map((entry) => path.join(PRESETS_DIR, entry.name))
    .sort((a, b) => a.localeCompare(b));
}

function loadPresets() {
  const presets = {};

  for (const filePath of listPresetFiles()) {
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      throw new Error(`Invalid preset file: ${filePath}`);
    }

    const name = parsed.name || path.basename(filePath, ".json");
    if (presets[name]) {
      throw new Error(
        `Duplicate preset name "${name}" found in ${filePath} and ${presets[name].sourceFile}.`,
      );
    }

    presets[name] = {
      ...parsed,
      name,
      sourceFile: filePath,
      sourceDir: path.dirname(filePath),
    };
  }

  return presets;
}

function getPreset(name, presets) {
  if (!name) {
    return null;
  }

  const preset = presets[name];
  if (!preset) {
    throw new Error(
      `Unknown preset "${name}". Available presets: ${Object.keys(presets).join(", ")}.`,
    );
  }

  return preset;
}

function printPresets(presets) {
  const entries = Object.values(presets);
  if (entries.length === 0) {
    console.log(`No presets found in ${PRESETS_DIR}`);
    return;
  }

  console.log("Available presets:");
  for (const preset of entries) {
    const personaLabel = preset.personaFile || "(none)";
    console.log(`- ${preset.name}  voice=${preset.voice || DEFAULT_VOICE}  persona=${personaLabel}`);
  }
}

function buildMessages(userText, assistantText) {
  const messages = [];

  if (userText) {
    messages.push({
      role: "user",
      content: userText,
    });
  }

  messages.push({
    role: "assistant",
    content: assistantText,
  });

  return messages;
}

function resolvePathFromBase(targetPath, baseDir) {
  if (path.isAbsolute(targetPath)) {
    return targetPath;
  }

  return path.resolve(baseDir, targetPath);
}

function readPersonaFile(personaPath, baseDir = process.cwd()) {
  const resolvedPath = resolvePathFromBase(personaPath, baseDir);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Persona file not found: ${resolvedPath}`);
  }

  const content = fs.readFileSync(resolvedPath, "utf8").trim();
  if (!content) {
    throw new Error(`Persona file is empty: ${resolvedPath}`);
  }

  return {
    path: resolvedPath,
    content: content.slice(0, MAX_PERSONA_CHARS),
  };
}

function getPersonaName(personaContent, personaPath) {
  const headingMatch = personaContent.match(/^#\s+(.+)$/m);
  if (headingMatch) {
    return headingMatch[1].trim();
  }

  return path.basename(personaPath, path.extname(personaPath));
}

function buildPersonaInstruction(persona) {
  if (!persona) {
    return "";
  }

  const personaName = getPersonaName(persona.content, persona.path);
  return [
    `请根据以下角色设定来演绎台词，角色名：${personaName}。`,
    "保持原台词字面内容，不要改写，不要增删句子。",
    "重点只体现在语气、节奏、情绪、停顿、亲疏感、魅惑感或压迫感等表达方式上。",
    "如果设定偏中文角色，请优先使用自然中文口吻来呈现。",
    "角色设定如下：",
    persona.content,
  ].join("\n");
}

function buildUserInstruction({ user, persona }) {
  const parts = [];

  if (user) {
    parts.push(user);
  }

  if (persona) {
    parts.push(buildPersonaInstruction(persona));
  }

  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

function decorateText(text, style) {
  if (!style) {
    return text;
  }

  return `<style>${style}</style>${text}`;
}

function getOutputPath(outPath, format) {
  if (outPath) {
    return path.resolve(process.cwd(), outPath);
  }

  return path.resolve(process.cwd(), `output.${format}`);
}

function findWavChunks(buffer) {
  if (buffer.length < 12) {
    throw new Error("WAV file is too small.");
  }

  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Unsupported WAV container.");
  }

  let offset = 12;
  let fmtChunk = null;
  let dataChunk = null;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;

    if (dataEnd > buffer.length) {
      throw new Error("Invalid WAV chunk layout.");
    }

    if (chunkId === "fmt ") {
      fmtChunk = {
        offset,
        size: chunkSize,
        dataStart,
        dataEnd,
      };
    }

    if (chunkId === "data") {
      dataChunk = {
        offset,
        size: chunkSize,
        dataStart,
        dataEnd,
      };
      break;
    }

    offset = dataEnd + (chunkSize % 2);
  }

  if (!fmtChunk || !dataChunk) {
    throw new Error("WAV file is missing required fmt/data chunks.");
  }

  return { fmtChunk, dataChunk };
}

function createSilenceBuffer(byteLength, bitsPerSample) {
  if (bitsPerSample === 8) {
    return Buffer.alloc(byteLength, 128);
  }

  return Buffer.alloc(byteLength, 0);
}

function padWavAudio(buffer, padStartMs, padEndMs) {
  if (padStartMs === 0 && padEndMs === 0) {
    return buffer;
  }

  const { fmtChunk, dataChunk } = findWavChunks(buffer);
  const formatTag = buffer.readUInt16LE(fmtChunk.dataStart);
  const channels = buffer.readUInt16LE(fmtChunk.dataStart + 2);
  const sampleRate = buffer.readUInt32LE(fmtChunk.dataStart + 4);
  const blockAlign = buffer.readUInt16LE(fmtChunk.dataStart + 12);
  const bitsPerSample = buffer.readUInt16LE(fmtChunk.dataStart + 14);

  if (!channels || !sampleRate || !blockAlign || !bitsPerSample) {
    throw new Error("Invalid WAV fmt chunk.");
  }

  if (formatTag !== 1 && formatTag !== 3) {
    throw new Error(`Unsupported WAV format tag: ${formatTag}`);
  }

  const bytesPerSecond = sampleRate * blockAlign;
  const leadingBytes = Math.round((padStartMs / 1000) * bytesPerSecond / blockAlign) * blockAlign;
  const trailingBytes = Math.round((padEndMs / 1000) * bytesPerSecond / blockAlign) * blockAlign;

  if (leadingBytes === 0 && trailingBytes === 0) {
    return buffer;
  }

  const dataPrefix = buffer.subarray(0, dataChunk.dataStart);
  const audioData = buffer.subarray(dataChunk.dataStart, dataChunk.dataEnd);
  const dataSuffix = buffer.subarray(dataChunk.dataEnd);
  const paddedData = Buffer.concat([
    createSilenceBuffer(leadingBytes, bitsPerSample),
    audioData,
    createSilenceBuffer(trailingBytes, bitsPerSample),
  ]);
  const result = Buffer.concat([dataPrefix, paddedData, dataSuffix]);

  result.writeUInt32LE(result.length - 8, 4);
  result.writeUInt32LE(paddedData.length, dataChunk.offset + 4);

  return result;
}

function trimWavAudio(buffer, trimStartMs, trimEndMs) {
  if (trimStartMs === 0 && trimEndMs === 0) {
    return buffer;
  }

  const { fmtChunk, dataChunk } = findWavChunks(buffer);
  const channels = buffer.readUInt16LE(fmtChunk.dataStart + 2);
  const sampleRate = buffer.readUInt32LE(fmtChunk.dataStart + 4);
  const blockAlign = buffer.readUInt16LE(fmtChunk.dataStart + 12);

  if (!channels || !sampleRate || !blockAlign) {
    throw new Error("Invalid WAV fmt chunk.");
  }

  const bytesPerSecond = sampleRate * blockAlign;
  const trimLeadingBytes = Math.round((trimStartMs / 1000) * bytesPerSecond / blockAlign) * blockAlign;
  const trimTrailingBytes = Math.round((trimEndMs / 1000) * bytesPerSecond / blockAlign) * blockAlign;
  const audioData = buffer.subarray(dataChunk.dataStart, dataChunk.dataEnd);

  if (trimLeadingBytes + trimTrailingBytes >= audioData.length) {
    throw new Error("Trim settings remove the entire WAV payload.");
  }

  const trimmedData = audioData.subarray(trimLeadingBytes, audioData.length - trimTrailingBytes);
  const dataPrefix = buffer.subarray(0, dataChunk.dataStart);
  const dataSuffix = buffer.subarray(dataChunk.dataEnd);
  const result = Buffer.concat([dataPrefix, trimmedData, dataSuffix]);

  result.writeUInt32LE(result.length - 8, 4);
  result.writeUInt32LE(trimmedData.length, dataChunk.offset + 4);

  return result;
}

async function synthesizeSpeech({
  apiKey,
  text,
  user,
  style,
  voice = DEFAULT_VOICE,
  format = DEFAULT_FORMAT,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!SUPPORTED_FORMATS.has(format)) {
    throw new Error(
      `Unsupported format "${format}". Use one of: ${Array.from(SUPPORTED_FORMATS).join(", ")}.`,
    );
  }

  const payload = {
    model: "mimo-v2-tts",
    messages: buildMessages(user, decorateText(text, style)),
    audio: {
      format,
      voice,
    },
  };

  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error && error.name === "TimeoutError") {
      throw new Error(`MiMo API request timed out after ${timeoutMs}ms.`);
    }

    if (error && error.name === "AbortError") {
      throw new Error(`MiMo API request was aborted after ${timeoutMs}ms.`);
    }

    const details = error && error.cause && error.cause.message
      ? `${error.message}: ${error.cause.message}`
      : error && error.message
        ? error.message
        : String(error);
    throw new Error(`MiMo API network error: ${details}`);
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`MiMo API request failed (${response.status}): ${body}`);
  }

  const result = await response.json();
  const audioBase64 = result?.choices?.[0]?.message?.audio?.data;

  if (!audioBase64) {
    throw new Error(
      `MiMo API returned no audio payload: ${JSON.stringify(result, null, 2)}`,
    );
  }

  return Buffer.from(audioBase64, "base64");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printUsage();
    return;
  }

  const shouldLoadPresets = args.listPresets || args.preset;
  const presets = shouldLoadPresets ? loadPresets() : {};

  if (args.listPresets) {
    printPresets(presets);
    return;
  }

  if (!args.text) {
    printUsage();
    throw new Error("Missing required --text argument.");
  }

  const preset = getPreset(args.preset, presets);
  const format = (args.format || DEFAULT_FORMAT).toLowerCase();
  const outputPath = getOutputPath(args.out, format);
  const apiKey = getApiKey(args["api-key"]);
  const timeoutMs = getTimeoutMs(args.timeout || process.env.MIMO_TIMEOUT_MS);
  const padStartMs = getPaddingMs(
    args["pad-start-ms"],
    preset ? preset.padStartMs : DEFAULT_PAD_START_MS,
    "pad-start-ms",
  );
  const padEndMs = getPaddingMs(
    args["pad-end-ms"],
    preset ? preset.padEndMs : DEFAULT_PAD_END_MS,
    "pad-end-ms",
  );
  const trimStartMs = getPaddingMs(
    args["trim-start-ms"],
    preset ? preset.trimStartMs : DEFAULT_TRIM_START_MS,
    "trim-start-ms",
  );
  const trimEndMs = getPaddingMs(
    args["trim-end-ms"],
    preset ? preset.trimEndMs : DEFAULT_TRIM_END_MS,
    "trim-end-ms",
  );
  const personaPath = args["persona-file"] || (preset ? preset.personaFile : undefined);
  const personaBaseDir = args["persona-file"]
    ? process.cwd()
    : preset
      ? preset.sourceDir
      : process.cwd();
  const persona = personaPath ? readPersonaFile(personaPath, personaBaseDir) : null;
  const userInstruction = buildUserInstruction({
    user: args.user,
    persona,
  });

  let audioBuffer = await synthesizeSpeech({
    apiKey,
    text: args.text,
    user: userInstruction,
    style: args.style,
    voice: args.voice || (preset ? preset.voice : DEFAULT_VOICE),
    format,
    timeoutMs,
  });

  if (format === "wav") {
    audioBuffer = trimWavAudio(audioBuffer, trimStartMs, trimEndMs);
    audioBuffer = padWavAudio(audioBuffer, padStartMs, padEndMs);
  } else if (padStartMs > 0 || padEndMs > 0 || trimStartMs > 0 || trimEndMs > 0) {
    console.error(
      `Padding/trim is only applied to wav output. Current format "${format}" will be written without edge processing.`,
    );
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, audioBuffer);

  console.log(`Saved audio to ${outputPath}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
