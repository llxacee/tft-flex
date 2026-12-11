const fs = require('fs');
const path = require('path');

const FALLBACK_DIR = path.join(__dirname, '..', 'public', 'fallback-data');

function readFallbackJson(fileName, fallbackValue = null) {
  try {
    const filePath = path.join(FALLBACK_DIR, fileName);
    if (!fs.existsSync(filePath)) return fallbackValue;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallbackValue;
  }
}

function readFallbackMetaComps() {
  const data = readFallbackJson('meta-comps.json', []);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.comps)) return data.comps;
  return [];
}

module.exports = {
  FALLBACK_DIR,
  readFallbackJson,
  readFallbackMetaComps,
};
