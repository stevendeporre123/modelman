const { setModelTags, getModel } = require('./database');
const logger = require('./logger');

/**
 * Rule-based auto-tagger using filename patterns + optional AI via Ollama.
 * Falls back gracefully if Ollama is not available.
 */

const TAG_RULES = [
  // Category
  { pattern: /figurin|miniature|mini|bust|statue|figure/i, tags: ['figurine', 'miniature'] },
  { pattern: /organizer|holder|tray|box|container|storage/i, tags: ['organizer', 'storage'] },
  { pattern: /tool|wrench|clamp|jig|fixture|workholding/i, tags: ['tool', 'workshop'] },
  { pattern: /vase|pot|planter|bowl|cup|mug/i, tags: ['household', 'decorative'] },
  { pattern: /phone|mount|stand|dock|bracket/i, tags: ['mount', 'holder'] },
  { pattern: /gears?|mechanical|motor|actuator/i, tags: ['mechanical', 'functional'] },
  { pattern: /cosplay|armor|prop|helmet|sword|shield/i, tags: ['cosplay', 'prop'] },
  { pattern: /architecture|building|house|tower|bridge/i, tags: ['architecture', 'model'] },
  { pattern: /toy|game|puzzle|dice|chess|lego/i, tags: ['toy', 'game'] },
  { pattern: /jewelry|ring|necklace|bracelet|pendant/i, tags: ['jewelry', 'wearable'] },
  { pattern: /fan.?art|anime|manga|character/i, tags: ['fan-art', 'character'] },
  { pattern: /replacement|repair|spare.?part/i, tags: ['replacement-part', 'repair'] },
  // Materials / settings hints
  { pattern: /flex|tpu|rubber|elastic/i, tags: ['flexible', 'tpu'] },
  { pattern: /resin|sla|msla/i, tags: ['resin'] },
  { pattern: /multi.?color|mmu|ams|filament.?change/i, tags: ['multi-color'] },
  // Scale
  { pattern: /1[:/]12|dollhouse/i, tags: ['scale-1:12', 'dollhouse'] },
  { pattern: /1[:/]87|ho.?scale/i, tags: ['scale-HO', 'model-railroad'] },
  // Collections
  { pattern: /mandalorian|star.?wars|trooper/i, tags: ['star-wars', 'fan-art'] },
  { pattern: /pokemon|pikachu|bulbasaur/i, tags: ['pokemon', 'fan-art'] },
  { pattern: /dnd|dungeon|dragon|rpg/i, tags: ['dnd', 'tabletop'] },
];

async function autoTagModel(modelId, name, filepath) {
  const existingModel = getModel(modelId);
  if (!existingModel) return;

  // Keep existing tags, add to them
  const existingTags = new Set(existingModel.tags || []);
  const autoTags = new Set();

  // Rule-based tagging from name
  const searchStr = name + ' ' + (existingModel.description || '');
  for (const rule of TAG_RULES) {
    if (rule.pattern.test(searchStr)) {
      rule.tags.forEach(t => autoTags.add(t));
    }
  }

  // Filetype tags from files
  (existingModel.files || []).forEach(f => { if (f.filetype) autoTags.add(f.filetype); });

  // Try Ollama if configured
  if (process.env.OLLAMA_URL) {
    const aiTags = await getAiTags(name, existingModel.description);
    aiTags.forEach(t => autoTags.add(t));
  }

  // Merge with existing
  const merged = [...new Set([...existingTags, ...autoTags])];

  if (autoTags.size > 0) {
    setModelTags(modelId, merged);
    logger.debug(`Auto-tagged "${name}": ${[...autoTags].join(', ')}`);
  }
}

async function getAiTags(name, description = '') {
  try {
    const prompt = `You are a 3D printing file organizer. Given this model name and description, return 3-7 relevant lowercase tags as a JSON array of strings. No explanation, just the JSON array.

Model name: "${name}"
Description: "${description}"

Tags should be from categories like: type (figurine, tool, organizer), theme (star-wars, functional, decorative), scale, material hints, or use-case.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(`${process.env.OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || 'llama3',
        prompt,
        stream: false
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!res.ok) return [];
    const data = await res.json();
    const text = data.response || '';
    const match = text.match(/\[.*?\]/s);
    if (!match) return [];
    return JSON.parse(match[0]).map(t => String(t).toLowerCase().trim()).filter(Boolean);
  } catch (err) {
    logger.debug(`Ollama AI tagging skipped: ${err.message}`);
    return [];
  }
}

module.exports = { autoTagModel };
